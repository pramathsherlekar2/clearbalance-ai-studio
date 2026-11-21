import { useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  GraduationCap,
  Heart,
  HeartPulse,
  Home,
  Landmark,
  MapPin,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { deleteSavedScenario, saveSimulationScenario } from '../../lib/firestoreService';
import { formatCurrency } from '../../lib/formatters';
import { Button, Card } from '../ui/Primitives';

type LifeEventType =
  | 'job_loss'
  | 'salary_cut'
  | 'salary_increase'
  | 'rent_increase'
  | 'medical_shock'
  | 'relocation'
  | 'education_expense'
  | 'marriage_expense'
  | 'new_loan'
  | 'family_emergency';

interface MonthDepletionRow {
  month: number;
  monthlyCashDelta: number;
  reserveRemaining: number;
  shortfall: number;
}

function calcLoanEmi(principal: number, annualApr: number, tenureMonths: number): number {
  if (principal <= 0 || tenureMonths <= 0) return 0;
  const r = annualApr / 100 / 12;
  if (r === 0) return Math.round(principal / tenureMonths);
  const factor = Math.pow(1 + r, tenureMonths);
  return Math.round((principal * r * factor) / (factor - 1));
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
  const [salaryIncreasePct, setSalaryIncreasePct] = useState(20);
  const [salaryIncreaseMonths, setSalaryIncreaseMonths] = useState(12);
  const [medicalCost, setMedicalCost] = useState(25000);
  const [relocationMovingCost, setRelocationMovingCost] = useState(40000);
  const [relocationRentDelta, setRelocationRentDelta] = useState(6000);
  const [educationCost, setEducationCost] = useState(120000);
  const [educationMonths, setEducationMonths] = useState(12);
  const [marriageCost, setMarriageCost] = useState(250000);
  const [newLoanPrincipal, setNewLoanPrincipal] = useState(300000);
  const [newLoanApr, setNewLoanApr] = useState(10.5);
  const [newLoanTenure, setNewLoanTenure] = useState(36);
  const [familyEmergencyOneTime, setFamilyEmergencyOneTime] = useState(50000);
  const [familySupportMonthly, setFamilySupportMonthly] = useState(5000);
  const [familySupportMonths, setFamilySupportMonths] = useState(6);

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
    model.categoryBreakdown.find((c) => c.category === 'Housing' || c.category === 'Rent & Bills')?.amount ||
    fixedExpenses;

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
          : `Over ${durationMonths} month(s), outflows total ${formatCurrency(cumulativeReserveDepletion, currency)}, exhausting your ${formatCurrency(emergencyFund, currency)} emergency fund and creating a ${formatCurrency(shortfallAmount, currency)} shortfall.${!tightenDiscretionary ? ' Toggle Lean Budget above to cut discretionary burn.' : ''}`;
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
      recoveryTip = `Cumulative income reduction is ${formatCurrency(cumulativeIncomeLoss, currency)} over ${durationMonths} months. ${monthlyDeficit > 0 ? `Your budget runs a ${formatCurrency(monthlyDeficit, currency)}/mo deficit.` : `Reduced income (${formatCurrency(reducedIncome, currency)}/mo) still covers your burn.`}`;
    } else if (eventType === 'salary_increase') {
      durationMonths = salaryIncreaseMonths;
      const gain = Math.round((baseIncome * salaryIncreasePct) / 100);
      monthlyCashFlowImpact = gain;
      const newNetSurplus = Math.max(0, baseIncome + gain - effectiveMonthlyBurn);
      cumulativeReserveDepletion = 0;
      remainingReserve = Math.round(emergencyFund + gain * durationMonths * 0.5);
      goalDelayMonths = gain > 0 ? -Math.min(12, Math.max(1, Math.round((salaryIncreasePct / 100) * 6))) : 0;
      title = `Salary Increase (+${salaryIncreasePct}% over ${durationMonths} mo)`;

      for (let m = 1; m <= Math.min(12, durationMonths); m++) {
        timeline.push({
          month: m,
          monthlyCashDelta: gain,
          reserveRemaining: Math.round(emergencyFund + gain * m * 0.5),
          shortfall: 0,
        });
      }
      recoveryTip = `A +${salaryIncreasePct}% raise adds ${formatCurrency(gain, currency)}/mo (${formatCurrency(gain * durationMonths, currency)} over ${durationMonths} mos). Routing 50% of the raise to reserves lifts post-hike monthly surplus to ${formatCurrency(newNetSurplus, currency)} and accelerates goal dates.`;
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

      for (let m = 1; m <= Math.min(12, durationMonths); m++) {
        const resAfter = emergencyFund - monthlyReserveDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -rentDelta,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }
      recoveryTip = `A +${formatCurrency(rentDelta, currency)}/mo rent increase reduces cash flow by ${formatCurrency(rentDelta * durationMonths, currency)} over ${durationMonths} months.`;
    } else if (eventType === 'medical_shock') {
      durationMonths = 1;
      monthlyCashFlowImpact = -medicalCost;
      cumulativeReserveDepletion = medicalCost;
      const rawRemaining = emergencyFund - medicalCost;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths = baseSurplus > 0 ? Math.max(1, Math.ceil(medicalCost / Math.max(1, baseSurplus))) : 6;
      title = `Medical Emergency (${formatCurrency(medicalCost, currency)})`;
      timeline.push({ month: 1, monthlyCashDelta: -medicalCost, reserveRemaining: remainingReserve, shortfall: shortfallAmount });
      recoveryTip =
        shortfallAmount === 0
          ? `Your emergency fund absorbs the ${formatCurrency(medicalCost, currency)} shock without debt, leaving ${formatCurrency(remainingReserve, currency)}.`
          : `Medical bill exceeds your emergency fund by ${formatCurrency(shortfallAmount, currency)}. Check health insurance reimbursement and pause non-essential goal transfers.`;
    } else if (eventType === 'relocation') {
      durationMonths = 12;
      monthlyExpenseIncrease = relocationRentDelta;
      monthlyCashFlowImpact = -relocationRentDelta;
      const ongoingDeficit = Math.max(0, effectiveMonthlyBurn + relocationRentDelta - baseIncome);
      cumulativeReserveDepletion = Math.round(relocationMovingCost + ongoingDeficit * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        baseSurplus > 0
          ? Math.max(1, Math.ceil((relocationMovingCost + relocationRentDelta * 6) / Math.max(1, baseSurplus)))
          : 6;
      title = `Relocation (${formatCurrency(relocationMovingCost, currency)} upfront)`;

      for (let m = 1; m <= 12; m++) {
        const resAfter = emergencyFund - relocationMovingCost - ongoingDeficit * m;
        timeline.push({
          month: m,
          monthlyCashDelta: m === 1 ? -(relocationMovingCost + relocationRentDelta) : -relocationRentDelta,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }
      recoveryTip = `Upfront moving & security deposit (${formatCurrency(relocationMovingCost, currency)}) plus ${formatCurrency(relocationRentDelta, currency)}/mo cost shift adjusts 12-month liquidity to ${formatCurrency(remainingReserve, currency)}.`;
    } else if (eventType === 'education_expense') {
      durationMonths = educationMonths;
      const monthlyInstallment = Math.round(educationCost / Math.max(1, educationMonths));
      monthlyExpenseIncrease = monthlyInstallment;
      monthlyCashFlowImpact = -monthlyInstallment;
      const monthlyDraw = Math.max(0, effectiveMonthlyBurn + monthlyInstallment - baseIncome);
      cumulativeReserveDepletion = Math.round(monthlyDraw * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        baseSurplus > 0 ? Math.max(1, Math.round(educationCost / Math.max(1, baseSurplus * 2))) : durationMonths;
      title = `Education / Upskilling (${formatCurrency(educationCost, currency)})`;

      for (let m = 1; m <= Math.min(12, durationMonths); m++) {
        const resAfter = emergencyFund - monthlyDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -monthlyInstallment,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }
      recoveryTip = `Spreading ${formatCurrency(educationCost, currency)} across ${durationMonths} monthly installments equals ${formatCurrency(monthlyInstallment, currency)}/mo. ${monthlyDraw > 0 ? `Requires ${formatCurrency(monthlyDraw, currency)}/mo from savings.` : 'Covered within your existing monthly cash flow.'}`;
    } else if (eventType === 'marriage_expense') {
      durationMonths = 1;
      monthlyCashFlowImpact = -marriageCost;
      cumulativeReserveDepletion = marriageCost;
      const rawRemaining = emergencyFund - marriageCost;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths = baseSurplus > 0 ? Math.max(1, Math.ceil(marriageCost / Math.max(1, baseSurplus))) : 12;
      title = `Marriage / Milestone Event (${formatCurrency(marriageCost, currency)})`;
      timeline.push({ month: 1, monthlyCashDelta: -marriageCost, reserveRemaining: remainingReserve, shortfall: shortfallAmount });
      recoveryTip =
        shortfallAmount === 0
          ? `Event budget of ${formatCurrency(marriageCost, currency)} is covered by current liquid reserves, leaving ${formatCurrency(remainingReserve, currency)}.`
          : `Leaves a ${formatCurrency(shortfallAmount, currency)} funding gap above your emergency fund. Build a dedicated sinking-fund goal ${Math.ceil(shortfallAmount / Math.max(1, baseSurplus || 10000))} months in advance to avoid high-interest debt.`;
    } else if (eventType === 'new_loan') {
      durationMonths = newLoanTenure;
      const emi = calcLoanEmi(newLoanPrincipal, newLoanApr, newLoanTenure);
      monthlyExpenseIncrease = emi;
      monthlyCashFlowImpact = -emi;
      const monthlyDraw = Math.max(0, effectiveMonthlyBurn + emi - baseIncome);
      const previewHorizon = Math.min(12, newLoanTenure);
      cumulativeReserveDepletion = Math.round(monthlyDraw * previewHorizon);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths = baseSurplus > 0 ? Math.max(1, Math.round((emi * 12) / Math.max(1, baseSurplus))) : 12;
      title = `New Loan EMI (${formatCurrency(emi, currency)}/mo for ${newLoanTenure} mo)`;

      for (let m = 1; m <= previewHorizon; m++) {
        const resAfter = emergencyFund - monthlyDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: -emi,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }
      const totalInterest = Math.max(0, emi * newLoanTenure - newLoanPrincipal);
      recoveryTip = `At ${newLoanApr}% APR over ${newLoanTenure} months, fixed EMI is ${formatCurrency(emi, currency)}/mo (total interest ${formatCurrency(totalInterest, currency)}). ${monthlyDraw > 0 ? 'Warning: EMI pushes monthly outflows above current income.' : 'Fits inside current monthly cash flow.'}`;
    } else {
      // family_emergency
      durationMonths = familySupportMonths;
      monthlyExpenseIncrease = familySupportMonthly;
      monthlyCashFlowImpact = -familySupportMonthly;
      const monthlyDraw = Math.max(0, effectiveMonthlyBurn + familySupportMonthly - baseIncome);
      cumulativeReserveDepletion = Math.round(familyEmergencyOneTime + monthlyDraw * durationMonths);
      const rawRemaining = emergencyFund - cumulativeReserveDepletion;
      remainingReserve = Math.max(0, Math.round(rawRemaining));
      shortfallAmount = rawRemaining < 0 ? Math.abs(Math.round(rawRemaining)) : 0;
      goalDelayMonths =
        baseSurplus > 0
          ? Math.max(1, Math.ceil(cumulativeReserveDepletion / Math.max(1, baseSurplus)))
          : durationMonths;
      title = `Family Emergency (${formatCurrency(familyEmergencyOneTime, currency)} + ${formatCurrency(familySupportMonthly, currency)}/mo)`;

      for (let m = 1; m <= Math.min(12, durationMonths); m++) {
        const resAfter = emergencyFund - familyEmergencyOneTime - monthlyDraw * m;
        timeline.push({
          month: m,
          monthlyCashDelta: m === 1 ? -(familyEmergencyOneTime + familySupportMonthly) : -familySupportMonthly,
          reserveRemaining: Math.max(0, Math.round(resAfter)),
          shortfall: resAfter < 0 ? Math.abs(Math.round(resAfter)) : 0,
        });
      }
      recoveryTip = `Combined upfront aid (${formatCurrency(familyEmergencyOneTime, currency)}) and ${durationMonths}-month recurring support (${formatCurrency(familySupportMonthly, currency)}/mo) reduces reserves by ${formatCurrency(cumulativeReserveDepletion, currency)}.`;
    }

    const postEventRunwayMonths =
      effectiveMonthlyBurn + monthlyExpenseIncrease > 0
        ? Number((remainingReserve / (effectiveMonthlyBurn + monthlyExpenseIncrease)).toFixed(1))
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
    salaryIncreasePct,
    salaryIncreaseMonths,
    medicalCost,
    relocationMovingCost,
    relocationRentDelta,
    educationCost,
    educationMonths,
    marriageCost,
    newLoanPrincipal,
    newLoanApr,
    newLoanTenure,
    familyEmergencyOneTime,
    familySupportMonthly,
    familySupportMonths,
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
        savingsImpact:
          eventType === 'salary_increase'
            ? result.monthlyCashFlowImpact * result.durationMonths
            : -result.cumulativeReserveDepletion,
        runwayMonths: result.postEventRunwayMonths,
        goalDelayMonths: result.goalDelayMonths,
      });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const events: Array<{ id: LifeEventType; label: string; sub: string; icon: React.ReactNode }> = [
    { id: 'job_loss', label: 'Job Loss', sub: `${jobLossMonths} month(s)`, icon: <Briefcase className="w-4 h-4" /> },
    { id: 'salary_cut', label: 'Salary Reduction', sub: `-${salaryCutPct}% (${salaryCutMonths}m)`, icon: <TrendingDown className="w-4 h-4" /> },
    { id: 'salary_increase', label: 'Salary Increase', sub: `+${salaryIncreasePct}% (${salaryIncreaseMonths}m)`, icon: <TrendingUp className="w-4 h-4" /> },
    { id: 'rent_increase', label: 'Rent Increase', sub: `+${rentIncreasePct}% (${rentDurationMonths}m)`, icon: <Home className="w-4 h-4" /> },
    { id: 'medical_shock', label: 'Medical Emergency', sub: formatCurrency(medicalCost, currency), icon: <HeartPulse className="w-4 h-4" /> },
    { id: 'relocation', label: 'Relocation', sub: formatCurrency(relocationMovingCost, currency), icon: <MapPin className="w-4 h-4" /> },
    { id: 'education_expense', label: 'Education Cost', sub: formatCurrency(educationCost, currency), icon: <GraduationCap className="w-4 h-4" /> },
    { id: 'marriage_expense', label: 'Marriage / Event', sub: formatCurrency(marriageCost, currency), icon: <Heart className="w-4 h-4" /> },
    { id: 'new_loan', label: 'New Loan / EMI', sub: formatCurrency(newLoanPrincipal, currency), icon: <Landmark className="w-4 h-4" /> },
    { id: 'family_emergency', label: 'Family Emergency', sub: formatCurrency(familyEmergencyOneTime, currency), icon: <Users className="w-4 h-4" /> },
  ];

  const lifeSaved = savedScenarios.filter((s) => s.kind === 'life_event');
  const isPositiveEvent = eventType === 'salary_increase';

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#3B281B]">Life-Event Stress Simulator (10 Scenarios)</h2>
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

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 mb-6">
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
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#5A3E2B] border-[#5A3E2B] text-[#FAF6EC]'
                    : 'bg-[#FAF6EC] border-[#D8CCB7] text-[#3B281B] hover:bg-[#EFE7D8]'
                }`}
              >
                <div className="mb-1.5 opacity-90">{ev.icon}</div>
                <p className="text-xs font-bold leading-snug">{ev.label}</p>
                <p className={`text-[11px] mt-0.5 tabular-nums ${active ? 'text-[#DFD5C3]' : 'text-[#7D6857]'}`}>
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

          {eventType === 'salary_increase' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Salary Increase Percentage</span>
                  <span className="tabular-nums font-bold text-[#4A6833]">+{salaryIncreasePct}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  step={5}
                  value={salaryIncreasePct}
                  onChange={(e) => setSalaryIncreasePct(Number(e.target.value))}
                  className="w-full accent-[#87A96B] cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Projection Window</span>
                  <span className="tabular-nums font-bold">{salaryIncreaseMonths} months</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={24}
                  step={3}
                  value={salaryIncreaseMonths}
                  onChange={(e) => setSalaryIncreaseMonths(Number(e.target.value))}
                  className="w-full accent-[#87A96B] cursor-pointer"
                />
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

          {eventType === 'relocation' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                  Upfront Moving &amp; Security Deposit ({formatCurrency(relocationMovingCost, currency)})
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={relocationMovingCost}
                  onChange={(e) => setRelocationMovingCost(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                  Monthly Living / Rent Change ({formatCurrency(relocationRentDelta, currency)}/mo)
                </label>
                <input
                  type="number"
                  step={500}
                  value={relocationRentDelta}
                  onChange={(e) => setRelocationRentDelta(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          {eventType === 'education_expense' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Total Tuition / Course Fee</label>
                <input
                  type="number"
                  min={1000}
                  step={5000}
                  value={educationCost}
                  onChange={(e) => setEducationCost(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                  <span>Payment Schedule (Months)</span>
                  <span className="tabular-nums font-bold">{educationMonths} months</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={36}
                  step={1}
                  value={educationMonths}
                  onChange={(e) => setEducationMonths(Number(e.target.value))}
                  className="w-full accent-[#5A3E2B] cursor-pointer"
                />
              </div>
            </div>
          )}

          {eventType === 'marriage_expense' && (
            <div>
              <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-2">
                <span>Estimated Out-of-Pocket Celebration Budget</span>
                <span className="tabular-nums font-bold">{formatCurrency(marriageCost, currency)}</span>
              </div>
              <input
                type="range"
                min={25000}
                max={1500000}
                step={25000}
                value={marriageCost}
                onChange={(e) => setMarriageCost(Number(e.target.value))}
                className="w-full accent-[#5A3E2B] cursor-pointer"
              />
            </div>
          )}

          {eventType === 'new_loan' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Loan Principal</label>
                <input
                  type="number"
                  min={1000}
                  step={10000}
                  value={newLoanPrincipal}
                  onChange={(e) => setNewLoanPrincipal(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Annual APR (%)</label>
                <input
                  type="number"
                  min={0}
                  max={45}
                  step={0.5}
                  value={newLoanApr}
                  onChange={(e) => setNewLoanApr(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Tenure (Months)</label>
                <input
                  type="number"
                  min={3}
                  max={360}
                  step={3}
                  value={newLoanTenure}
                  onChange={(e) => setNewLoanTenure(Math.max(1, Number(e.target.value) || 12))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
            </div>
          )}

          {eventType === 'family_emergency' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Immediate Support Amount</label>
                <input
                  type="number"
                  min={0}
                  step={5000}
                  value={familyEmergencyOneTime}
                  onChange={(e) => setFamilyEmergencyOneTime(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Ongoing Support (/mo)</label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={familySupportMonthly}
                  onChange={(e) => setFamilySupportMonthly(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Support Duration (Months)</label>
                <input
                  type="number"
                  min={1}
                  max={36}
                  step={1}
                  value={familySupportMonths}
                  onChange={(e) => setFamilySupportMonths(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-3 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm tabular-nums"
                />
              </div>
            </div>
          )}
        </div>

        {/* Distinct Monthly vs Cumulative Impact Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">Monthly Cash-Flow Impact</p>
            <p
              className={`text-xl font-bold tabular-nums mt-1 ${
                result.monthlyCashFlowImpact >= 0 ? 'text-[#4A6833]' : 'text-[#B4532A]'
              }`}
            >
              {result.monthlyCashFlowImpact >= 0 ? '+' : ''}
              {formatCurrency(result.monthlyCashFlowImpact, currency)}/mo
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
              {eventType === 'job_loss'
                ? `Active burn: ${formatCurrency(effectiveMonthlyBurn, currency)}/mo`
                : 'Ongoing cash-flow delta'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">
              {isPositiveEvent
                ? `Cumulative ${result.durationMonths}-Mo Uplift`
                : result.durationMonths === 1
                  ? 'Total Reserve Impact'
                  : `Cumulative ${result.durationMonths}-Mo Impact`}
            </p>
            <p
              className={`text-xl font-bold tabular-nums mt-1 ${
                isPositiveEvent ? 'text-[#4A6833]' : 'text-[#962D1F]'
              }`}
            >
              {isPositiveEvent
                ? `+${formatCurrency(result.monthlyCashFlowImpact * result.durationMonths, currency)}`
                : `-${formatCurrency(
                    eventType === 'salary_cut' || eventType === 'job_loss'
                      ? result.cumulativeIncomeLoss
                      : result.cumulativeReserveDepletion,
                    currency
                  )}`}
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
              Reserve draw: {formatCurrency(result.cumulativeReserveDepletion, currency)}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <p className="text-xs font-medium text-[#6B5342]">Projected Emergency Fund</p>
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
            <p className="text-xs font-medium text-[#6B5342]">Goal Timeline Impact</p>
            <p
              className={`text-xl font-bold tabular-nums mt-1 ${
                result.goalDelayMonths <= 0 ? 'text-[#4A6833]' : 'text-[#D5851F]'
              }`}
            >
              {result.goalDelayMonths < 0
                ? `${Math.abs(result.goalDelayMonths)} mo faster`
                : `+${result.goalDelayMonths} months`}
            </p>
            <p className="text-[11px] text-[#7D6857] mt-1">
              Across {goals.length} active financial goal(s)
            </p>
          </div>
        </div>

        {/* Month-by-Month Reserve Depletion / Growth Breakdown */}
        {result.timeline.length > 1 && (
          <div className="p-4 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] mb-5">
            <h3 className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider mb-3">
              Month-by-Month Reserve Trajectory
            </h3>
            <div className="space-y-2">
              {result.timeline.map((row) => {
                const refMax = Math.max(1, emergencyFund, row.reserveRemaining);
                const pctLeft = Math.round((row.reserveRemaining / refMax) * 100);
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
                        style={{ width: `${Math.max(4, Math.min(100, pctLeft))}%` }}
                      />
                    </div>
                    <span className="col-span-4 text-right font-bold tabular-nums text-[#3B281B]">
                      {row.shortfall > 0
                        ? `Shortfall -${formatCurrency(row.shortfall, currency)}`
                        : `${formatCurrency(row.reserveRemaining, currency)} reserve`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div
          className={`p-4 rounded-xl border flex items-start gap-3 mb-5 ${
            isPositiveEvent ? 'bg-[#E4EEDB] border-[#9BB983]' : 'bg-[#F7EAD7] border-[#E2C291]'
          }`}
        >
          <ShieldAlert
            className={`w-5 h-5 shrink-0 mt-0.5 ${isPositiveEvent ? 'text-[#4A6833]' : 'text-[#B4532A]'}`}
          />
          <div>
            <p className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wide">
              Financial Recovery &amp; Planning Analysis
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
