import { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  HeartPulse,
  Home,
  ShieldAlert,
  Trash2,
  TrendingDown,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { deleteSavedScenario, saveSimulationScenario } from '../../lib/firestoreService';
import { formatCurrency } from '../../lib/formatters';
import { Button, Card } from '../ui/Primitives';

type LifeEventType = 'job_loss' | 'rent_increase' | 'salary_cut' | 'medical_shock';

interface MonthDepletionRow {
  month: number;
  monthlyCashDelta: number;
  reserveRemaining: number;
  shortfall: number;
}

export function LifeEventPage() {
  const { user, profile, goals, savedScenarios, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [eventType, setEventType] = useState<LifeEventType>('job_loss');
  const [jobLossMonths, setJobLossMonths] = useState(2);
  const [rentIncreasePct, setRentIncreasePct] = useState(20);
  const [rentDurationMonths, setRentDurationMonths] = useState(12);
  const [salaryCutPct, setSalaryCutPct] = useState(25);
  const [salaryCutMonths, setSalaryCutMonths] = useState(6);
  const [medicalCost, setMedicalCost] = useState(25000);
  const [tightenDiscretionary, setTightenDiscretionary] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const emergencyFund = profile?.emergencyFund ?? 0;
  const fixedExpenses = profile?.fixedExpenses ?? 0;
  const baseExpenses = model.monthlyExpenses > 0 ? model.monthlyExpenses : fixedExpenses;
  const variableExpenses = Math.max(0, baseExpenses - fixedExpenses);
  const effectiveMonthlyBurn = Math.max(
    0,
    tightenDiscretionary
      ? Math.round(fixedExpenses + variableExpenses * 0.5)
      : Math.round(baseExpenses)
  );
  const currentRent =
    model.categoryBreakdown.find((c) => c.category === 'Rent & Bills')?.amount || fixedExpenses;

  const result = useMemo(() => {
    const baseIncome = model.monthlyIncome;
    const baseSurplus = baseIncome - baseExpenses;

    let durationMonths = 1;
    let monthlyIncomeLoss = 0;
    let monthlyExpenseIncrease = 0;
    let monthlyCashFlowImpact = 0;
    let cumulativeIncomeLoss = 0;
    let cumulativeReserveDepletion = 0;
    let remainingReserve = emergencyFund;
    let shortfallAmount = 0;
    let goalDelayMonths = 0;
    let title = '';
    let recoveryTip = '';
    const timeline: MonthDepletionRow[] = [];

    if (eventType === 'job_loss') {
      durationMonths = jobLossMonths;
      monthlyIncomeLoss = baseIncome;
      // During job loss, monthly deficit equals active burn (income becomes 0)
      const monthlyDraw = effectiveMonthlyBurn;
      monthlyCashFlowImpact = -monthlyDraw;
      cumulativeIncomeLoss = Math.round(baseIncome * durationMonths);
      cumulativeReserveDepletion = Math.round(monthlyDraw * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        durationMonths + (shortfallAmount > 0 && baseSurplus > 0 ? Math.ceil(shortfallAmount / baseSurplus) : 0);
      title = `Job Loss (${durationMonths} mo${tightenDiscretionary ? ', Lean Budget' : ''})`;

      for (let m = 1; m <= durationMonths; m++) {
        const resAfter = emergencyFund - monthlyDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -monthlyDraw,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }

      recoveryTip =
        shortfallAmount === 0
          ? `Over ${durationMonths} month(s), ${formatCurrency(cumulativeIncomeLoss, currency)} in salary is interrupted and ${formatCurrency(cumulativeReserveDepletion, currency)} is drawn from your reserve, leaving ${formatCurrency(remainingReserve, currency)}.`
          : `Over ${durationMonths} month(s), outflows total ${formatCurrency(cumulativeReserveDepletion, currency)}, exhausting your ${formatCurrency(emergencyFund, currency)} emergency fund and creating a ${formatCurrency(shortfallAmount, currency)} shortfall.${!tightenDiscretionary ? ' Toggle "Lean Budget (-50% discretionary)" above to test cutting non-essentials.' : ''}`;
    } else if (eventType === 'rent_increase') {
      durationMonths = rentDurationMonths;
      const rentDelta = Math.round((Math.max(0, currentRent) * rentIncreasePct) / 100);
      monthlyExpenseIncrease = rentDelta;
      monthlyCashFlowImpact = -rentDelta;
      const postEventMonthlyNet = baseIncome - (effectiveMonthlyBurn + rentDelta);
      const monthlyReserveDraw = postEventMonthlyNet < 0 ? Math.abs(postEventMonthlyNet) : 0;
      cumulativeReserveDepletion = Math.round(monthlyReserveDraw * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        baseSurplus > 0
          ? Math.max(1, Math.round((rentDelta * durationMonths) / Math.max(1, baseSurplus)))
          : durationMonths;
      title = `Rent Increase (+${rentIncreasePct}% for ${durationMonths} mo)`;

      for (let m = 1; m <= durationMonths; m++) {
        const resAfter = emergencyFund - monthlyReserveDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -rentDelta,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }

      recoveryTip = `A +${formatCurrency(rentDelta, currency)}/mo rent increase reduces cash flow by ${formatCurrency(rentDelta * durationMonths, currency)} over ${durationMonths} months. ${monthlyReserveDraw > 0 ? `Your monthly budget runs a deficit of ${formatCurrency(monthlyReserveDraw, currency)}/mo.` : 'Your income still covers the increase, though monthly savings slow down.'}`;
    } else if (eventType === 'salary_cut') {
      durationMonths = salaryCutMonths;
      const incomeDrop = Math.round((baseIncome * salaryCutPct) / 100);
      monthlyIncomeLoss = incomeDrop;
      monthlyCashFlowImpact = -incomeDrop;
      cumulativeIncomeLoss = Math.round(incomeDrop * durationMonths);
      const reducedIncome = Math.max(0, baseIncome - incomeDrop);
      const monthlyDeficit = Math.max(0, effectiveMonthlyBurn - reducedIncome);
      cumulativeReserveDepletion = Math.round(monthlyDeficit * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths = Math.max(1, Math.round((durationMonths * salaryCutPct) / 50));
      title = `Salary Cut (-${salaryCutPct}% for ${durationMonths} mo)`;

      for (let m = 1; m <= durationMonths; m++) {
        const resAfter = emergencyFund - monthlyDeficit * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -incomeDrop,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }

      recoveryTip = `Cumulative income drop over ${durationMonths} months is ${formatCurrency(cumulativeIncomeLoss, currency)}. ${monthlyDeficit > 0 ? `Monthly expenses exceed reduced salary by ${formatCurrency(monthlyDeficit, currency)}/mo, draining ${formatCurrency(cumulativeReserveDepletion, currency)} from reserves.` : `Reduced income (${formatCurrency(reducedIncome, currency)}/mo) still covers your monthly burn of ${formatCurrency(effectiveMonthlyBurn, currency)}.`}`;
    } else {
      durationMonths = 1;
      monthlyCashFlowImpact = -medicalCost;
      cumulativeReserveDepletion = medicalCost;
      const rawRemaining = emergencyFund - medicalCost;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        baseSurplus > 0 ? Math.max(1, Math.ceil(medicalCost / Math.max(1, baseSurplus))) : 6;
      title = `Unexpected Medical Expense (${formatCurrency(medicalCost, currency)})`;

      timeline.push({
        month: 1,
        monthlyCashDelta: -medicalCost,
        reserveRemaining: remainingReserve,
        shortfall: shortfallAmount,
      });

      recoveryTip =
        shortfallAmount === 0
          ? `Your emergency fund absorbs the ${formatCurrency(medicalCost, currency)} shock without debt, leaving ${formatCurrency(remainingReserve, currency)} remaining.`
          : `This expense exceeds your emergency fund by ${formatCurrency(shortfallAmount, currency)}. Review medical coverage and pause non-essential goal transfers while rebuilding liquidity.`;
    }

    const postEventRunwayMonths =
      effectiveMonthlyBurn > 0
        ? Number((remainingReserve / effectiveMonthlyBurn).toFixed(1))
        : remainingReserve > 0
          ? 12
          : 0;

    return {
      title,
      durationMonths,
      monthlyIncomeLoss,
      monthlyExpenseIncrease,
      monthlyCashFlowImpact,
      cumulativeIncomeLoss,
      cumulativeReserveDepletion,
      remainingReserve,
      shortfallAmount,
      postEventRunwayMonths,
      goalDelayMonths,
      recoveryTip,
      timeline,
    };
  }, [
    eventType,
    jobLossMonths,
    rentIncreasePct,
    rentDurationMonths,
    salaryCutPct,
    salaryCutMonths,
    medicalCost,
    tightenDiscretionary,
    emergencyFund,
    effectiveMonthlyBurn,
    baseExpenses,
    currentRent,
    model.monthlyIncome,
    currency,
  ]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      await saveSimulationScenario(user.uid, {
        kind: 'life_event',
        title: result.title,
        summary: result.recoveryTip,
        monthlyDelta: result.monthlyCashFlowImpact,
        savingsImpact: -result.cumulativeReserveDepletion,
        runwayMonths: result.postEventRunwayMonths,
        goalDelayMonths: result.goalDelayMonths,
      });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const events = [
    { id: 'job_loss' as const, label: 'Job Loss', sub: `${jobLossMonths} month(s)`, icon: <Briefcase className="w-5 h-5" /> },
    { id: 'rent_increase' as const, label: 'Rent Increase', sub: `+${rentIncreasePct}% (${rentDurationMonths}m)`, icon: <Home className="w-5 h-5" /> },
    { id: 'salary_cut' as const, label: 'Salary Reduction', sub: `-${salaryCutPct}% (${salaryCutMonths}m)`, icon: <TrendingDown className="w-5 h-5" /> },
    { id: 'medical_shock' as const, label: 'Medical Expense', sub: formatCurrency(medicalCost, currency), icon: <HeartPulse className="w-5 h-5" /> },
  ];

  const lifeSaved = savedScenarios.filter((s) => s.kind === 'life_event');

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#3B281B]">Life-Event Stress Simulator</h2>
            <p className="text-xs sm:text-sm text-[#6B5342]">
              Live calculations driven by your real income ({formatCurrency(model.monthlyIncome, currency)}), burn ({formatCurrency(effectiveMonthlyBurn, currency)}/mo), and emergency fund ({formatCurrency(emergencyFund, currency)}).
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#D8CCB7] text-xs font-semibold text-[#5A3E2B] cursor-pointer self-start">
            <input
              type="checkbox"
              checked={tightenDiscretionary}
              onChange={(e) => setTightenDiscretionary(e.target.checked)}
              className="w-4 h-4 accent-[#5A3E2B]"
            />
            Lean Survival Budget (-50% discretionary)
          </label>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          {events.map((ev) => {
            const active = eventType === ev.id;
            return (
              <button
                key={ev.id}
                type="button"
                onClick={() => {
                  setEventType(ev.id);
                  setSavedNotice(false);
                }}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#5A3E2B] border-[#5A3E2B] text-[#FAF6EC]'
                    : 'bg-[#FAF6EC] border-[#D8CCB7] text-[#3B281B] hover:bg-[#EFE7D8]'
                }`}
              >
                <div className="mb-2 opacity-90">{ev.icon}</div>
                <p className="text-sm font-bold">{ev.label}</p>
                <p className={`text-xs mt-0.5 tabular-nums ${active ? 'text-[#DFD5C3]' : 'text-[#7D6857]'}`}>
                  {ev.sub}
                </p>
              </button>
            );
          })}
        </div>

        {/* Event-specific live controls */}
        <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] mb-6 space-y-4">
          {eventType === 'job_loss' && (
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                <span>Duration Without Income</span>
                <span className="tabular-nums text-sm font-bold">{jobLossMonths} month(s)</span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={jobLossMonths}
                onChange={(e) => setJobLossMonths(Number(e.target.value))}
                className="w-full accent-[#5A3E2B] cursor-pointer"
              />
              <div className="flex justify-between text-[11px] text-[#7D6857] mt-1">
                <span>1 month</span>
                <span>6 months</span>
                <span>12 months</span>
              </div>
            </div>
          )}

          {eventType === 'rent_increase' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Rent Increase Percentage</span>
                  <span className="tabular-nums font-bold">+{rentIncreasePct}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  step={5}
                  value={rentIncreasePct}
                  onChange={(e) => setRentIncreasePct(Number(e.target.value))}
                  className="w-full accent-[#5A3E2B] cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Duration Horizon</span>
                  <span className="tabular-nums font-bold">{rentDurationMonths} months</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={24}
                  step={1}
                  value={rentDurationMonths}
                  onChange={(e) => setRentDurationMonths(Number(e.target.value))}
                  className="w-full accent-[#5A3E2B] cursor-pointer"
                />
              </div>
            </div>
          )}

          {eventType === 'salary_cut' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Income Reduction Percentage</span>
                  <span className="tabular-nums font-bold">-{salaryCutPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={70}
                  step={5}
                  value={salaryCutPct}
                  onChange={(e) => setSalaryCutPct(Number(e.target.value))}
                  className="w-full accent-[#5A3E2B] cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Duration of Cut</span>
                  <span className="tabular-nums font-bold">{salaryCutMonths} months</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={1}
                  value={salaryCutMonths}
                  onChange={(e) => setSalaryCutMonths(Number(e.target.value))}
                  className="w-full accent-[#5A3E2B] cursor-pointer"
                />
              </div>
            </div>
          )}

          {eventType === 'medical_shock' && (
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                <span>Out-of-Pocket Medical Cost</span>
                <span className="tabular-nums font-bold">{formatCurrency(medicalCost, currency)}</span>
              </div>
              <input
                type="range"
                min={5000}
                max={300000}
                step={5000}
                value={medicalCost}
                onChange={(e) => setMedicalCost(Number(e.target.value))}
                className="w-full accent-[#5A3E2B] cursor-pointer"
              />
            </div>
          )}
        </div>

        {/* Distinct Monthly vs Cumulative Impact Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">Monthly Cash-Flow Impact</p>
            <p className="text-xl font-bold text-[#B4532A] tabular-nums mt-1">
              {formatCurrency(result.monthlyCashFlowImpact, currency)}/mo
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
              {eventType === 'job_loss'
                ? `Active burn: ${formatCurrency(effectiveMonthlyBurn, currency)}/mo`
                : 'Single-month cash impact'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">
              {eventType === 'medical_shock' ? 'Total Reserve Depletion' : `Cumulative ${result.durationMonths}-Mo Impact`}
            </p>
            <p className="text-xl font-bold text-[#962D1F] tabular-nums mt-1">
              -{formatCurrency(
                eventType === 'salary_cut' || eventType === 'job_loss'
                  ? result.cumulativeIncomeLoss
                  : result.cumulativeReserveDepletion,
                currency
              )}
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
              Reserve draw: {formatCurrency(result.cumulativeReserveDepletion, currency)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">Remaining Emergency Fund</p>
            <p
              className={`text-xl font-bold tabular-nums mt-1 ${
                result.shortfallAmount > 0 ? 'text-[#B4532A]' : 'text-[#3B281B]'
              }`}
            >
              {result.shortfallAmount > 0
                ? `-${formatCurrency(result.shortfallAmount, currency)} shortfall`
                : formatCurrency(result.remainingReserve, currency)}
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
              Post-event runway: {result.postEventRunwayMonths} months · Liabilities:{' '}
              {formatCurrency(model.liabilities, currency)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">Goal Delay Estimate</p>
            <p className="text-xl font-bold text-[#D5851F] tabular-nums mt-1">
              +{result.goalDelayMonths} months
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1">
              Across {goals.length} active financial goal(s)
            </p>
          </div>
        </div>

        {/* Month-by-Month Reserve Depletion Breakdown */}
        {result.timeline.length > 1 && (
          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] mb-5">
            <h3 className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider mb-3">
              Month-by-Month Reserve Depletion Trajectory
            </h3>
            <div className="space-y-2">
              {result.timeline.map((row) => {
                const pctLeft = emergencyFund > 0 ? Math.round((row.reserveRemaining / emergencyFund) * 100) : 0;
                return (
                  <div key={row.month} className="grid grid-cols-12 items-center gap-3 text-xs">
                    <span className="col-span-2 font-semibold text-[#3B281B] tabular-nums">
                      Month {row.month}
                    </span>
                    <div className="col-span-6 h-2.5 rounded-full bg-[#E5DBC9] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          row.shortfall > 0 ? 'bg-[#B4532A]' : 'bg-[#87A96B]'
                        }`}
                        style={{ width: `${Math.max(4, pctLeft)}%` }}
                      />
                    </div>
                    <span className="col-span-4 text-right font-bold tabular-nums text-[#3B281B]">
                      {row.shortfall > 0
                        ? `Shortfall -${formatCurrency(row.shortfall, currency)}`
                        : `${formatCurrency(row.reserveRemaining, currency)} left`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="p-4 rounded-xl bg-[#F7EAD7] border border-[#E2C291] flex items-start gap-3 mb-5">
          <ShieldAlert className="w-5 h-5 text-[#B4532A] shrink-0 mt-0.5" />
          <div>
            <p className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wide">
              Financial Recovery Analysis
            </p>
            <p className="text-sm text-[#3B281B] mt-1 leading-relaxed">{result.recoveryTip}</p>
          </div>
        </div>

        {savedNotice && (
          <div className="mb-4 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>Life-event stress test saved to your Living Money Model.</span>
          </div>
        )}

        <div className="flex justify-end">
          <Button variant="walnut" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Stress-Test'}
          </Button>
        </div>
      </Card>

      {lifeSaved.length > 0 && (
        <Card>
          <h3 className="text-base font-bold text-[#3B281B] mb-3">Saved Stress Tests</h3>
          <div className="space-y-2.5">
            {lifeSaved.map((sc) => (
              <div
                key={sc.id}
                className="p-3 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6] text-xs flex items-start justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-3 font-bold text-[#3B281B]">
                    <span>{sc.title}</span>
                    <span className="tabular-nums text-[#6B5342]">Runway: {sc.runwayMonths} mos</span>
                  </div>
                  <p className="text-[#6B5342] mt-1">{sc.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => user && deleteSavedScenario(user.uid, sc.id)}
                  aria-label={`Delete ${sc.title}`}
                  className="p-1.5 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
