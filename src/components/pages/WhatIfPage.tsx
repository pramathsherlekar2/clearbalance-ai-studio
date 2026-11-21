import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  GitCompare,
  HelpCircle,
  Loader2,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { apiPost } from '../../lib/apiClient';
import {
  addDebtAccount,
  deleteSavedScenario,
  saveProfileSnapshot,
  saveSimulationScenario,
  updateSavedScenario,
  updateUserProfile,
} from '../../lib/firestoreService';
import { buildFinancialContextForAI, formatCompactCurrency, formatCurrency } from '../../lib/formatters';
import {
  computeLoanEmi,
  computeWhatIfProjection,
  deserializeSavedScenario,
  normalizeScenario,
  parseWhatIfPromptLocally,
  ScenarioEventItem,
  ScenarioEventKind,
  serializeScenarioForStorage,
  shiftScenarioByMonths,
  WhatIfProjectionResult,
  WhatIfStructuredScenario,
} from '../../lib/whatIfEngine';
import { SavedScenario, TransactionCategory } from '../../types/finance';
import { Button, Card, Modal } from '../ui/Primitives';

const EXAMPLE_PROMPTS = [
  'Reduce dining expenses by 30%',
  'Increase rent by ₹5,000',
  'Reduce salary by 20%',
  'If I lose my job for 4 months',
  'If I lose my job for four months, spend ₹20,000 on relocation and then get a new job with a 15% lower salary',
  'Buy a car for ₹8,00,000 with ₹2,00,000 from savings and a ₹6,00,000 loan at 9.5% for 5 years',
  'Save an additional ₹8,000 monthly',
  'Repay multiple debts',
];

const EVENT_KIND_OPTIONS: Array<{ value: ScenarioEventKind; label: string }> = [
  { value: 'expense_delta', label: 'Monthly Expense (+/-)' },
  { value: 'income_delta', label: 'Monthly Income (+/-)' },
  { value: 'income_multiplier', label: 'Income % Change' },
  { value: 'one_time_outflow', label: 'One-Time Expense / Down Payment' },
  { value: 'one_time_inflow', label: 'One-Time Inflow / Bonus' },
  { value: 'loan_addition', label: 'New Loan / EMI' },
  { value: 'debt_extra_payment', label: 'Extra Debt Payoff (Monthly)' },
  { value: 'savings_contribution', label: 'Additional Monthly Savings' },
  { value: 'investment_contribution', label: 'Monthly Investment (Compound)' },
];

const HORIZON_PRESETS = [1, 3, 6, 12, 24, 60];

function TrajectorySvgChart({
  series,
  currency,
}: {
  series: WhatIfProjectionResult['monthlySeries'];
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!series || series.length === 0) return null;

  const width = 680;
  const height = 220;
  const padL = 62;
  const padR = 18;
  const padT = 18;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const allValues = series.flatMap((p) => [p.baselineBalance, p.scenarioBalance]);
  const rawMin = Math.min(0, ...allValues);
  const rawMax = Math.max(1000, ...allValues);
  const span = Math.max(100, rawMax - rawMin);
  const minVal = rawMin - span * 0.06;
  const maxVal = rawMax + span * 0.08;
  const valRange = Math.max(1, maxVal - minVal);

  const xFor = (i: number) =>
    series.length === 1 ? padL + innerW / 2 : padL + (i / (series.length - 1)) * innerW;
  const yFor = (val: number) => padT + innerH - ((val - minVal) / valRange) * innerH;

  const basePath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.baselineBalance).toFixed(1)}`)
    .join(' ');
  const scenPath = series
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${xFor(i).toFixed(1)},${yFor(p.scenarioBalance).toFixed(1)}`)
    .join(' ');

  const milestoneMonths = new Set([1, 3, 6, 12, 24, series.length]);
  const lastPt = series[series.length - 1];
  const scenarioAhead = lastPt.scenarioBalance >= lastPt.baselineBalance;
  const scenStroke = scenarioAhead ? '#5A7B41' : '#B4532A';

  const yTicks = [0, 0.33, 0.66, 1].map((t) => minVal + valRange * t);
  const activePt = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : lastPt;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 text-[#6B5342] font-medium">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-[#8C7864] inline-block" />
            Baseline Path
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: scenStroke }}>
            <span className="w-4 h-0.5 inline-block rounded" style={{ backgroundColor: scenStroke }} />
            Simulated Scenario
          </span>
        </div>
        <div className="text-[#3B281B] font-medium tabular-nums">
          <span>{activePt.label} (M{activePt.monthIndex}): </span>
          <span className="text-[#6B5342]">Base {formatCurrency(activePt.baselineBalance, currency)}</span>
          <span className="mx-1.5 text-[#A5947E]">·</span>
          <span style={{ color: scenStroke }} className="font-bold">
            Scenario {formatCurrency(activePt.scenarioBalance, currency)}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 overflow-visible select-none"
        role="img"
        aria-label="Baseline vs Scenario balance projection chart"
      >
        {yTicks.map((tickVal, idx) => {
          const y = yFor(tickVal);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E4DAC7" strokeWidth={1} />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-[#7D6857] text-[10px] tabular-nums"
              >
                {formatCompactCurrency(tickVal, currency)}
              </text>
            </g>
          );
        })}

        <path
          d={basePath}
          fill="none"
          stroke="#8C7864"
          strokeWidth={2}
          strokeDasharray="5 4"
        />
        <path d={scenPath} fill="none" stroke={scenStroke} strokeWidth={2.5} />

        {series.map((p, i) => {
          const isMilestone = milestoneMonths.has(p.monthIndex);
          const cx = xFor(i);
          const cy = yFor(p.scenarioBalance);
          const isHovered = hoverIdx === i;
          return (
            <g key={p.monthIndex}>
              {(isMilestone || isHovered) && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? 5 : 3.5}
                  fill={scenStroke}
                  stroke="#FAF6EC"
                  strokeWidth={1.5}
                />
              )}
              {isMilestone && (
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  className="fill-[#6B5342] text-[10px] font-medium tabular-nums"
                >
                  {p.monthIndex}m
                </text>
              )}
              <rect
                x={cx - Math.max(8, innerW / series.length / 2)}
                y={padT}
                width={Math.max(16, innerW / series.length)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
                onMouseLeave={() => setHoverIdx(null)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function WhatIfPage() {
  const { user, profile, transactions, recurringPayments, goals, debts, savedScenarios, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [promptInput, setPromptInput] = useState('Reduce dining expenses by 30%');
  const [clarificationReply, setClarificationReply] = useState('');
  const [parsedScenario, setParsedScenario] = useState<WhatIfStructuredScenario | null>(null);
  const [editedScenario, setEditedScenario] = useState<WhatIfStructuredScenario | null>(null);
  const [showAssumptionsEditor, setShowAssumptionsEditor] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState<string | null>(null);
  const [usedFallbackNotice, setUsedFallbackNotice] = useState<string | null>(null);

  const [customSaveTitle, setCustomSaveTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [applyingPlan, setApplyingPlan] = useState(false);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);

  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [delayedCounterpart, setDelayedCounterpart] = useState<WhatIfStructuredScenario | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const baseIncome = model.monthlyIncome || profile?.monthlyIncome || 0;

  const localScenario = useMemo(
    () => parseWhatIfPromptLocally(promptInput, model, recurringPayments, debts, profile),
    [promptInput, model, recurringPayments, debts, profile]
  );

  const activeScenario: WhatIfStructuredScenario = useMemo(() => {
    if (editedScenario) {
      return normalizeScenario(editedScenario, baseIncome);
    }
    if (parsedScenario && parsedScenario.title.toLowerCase() === promptInput.trim().toLowerCase()) {
      return normalizeScenario(parsedScenario, baseIncome);
    }
    if (localScenario) {
      return normalizeScenario(localScenario, baseIncome);
    }
    return normalizeScenario(
      {
        title: promptInput.trim() || 'Custom Financial Scenario',
        interpretationNote:
          'Describe any personal finance scenario or adjust parameters directly in the Assumption Editor.',
      },
      baseIncome
    );
  }, [editedScenario, parsedScenario, localScenario, promptInput, baseIncome]);

  useEffect(() => {
    setCustomSaveTitle(activeScenario.title);
  }, [activeScenario.title]);

  const projection = useMemo(
    () => computeWhatIfProjection(activeScenario, model, profile, goals, debts),
    [activeScenario, model, profile, goals, debts]
  );

  const delayedProjection = useMemo(
    () =>
      delayedCounterpart
        ? computeWhatIfProjection(delayedCounterpart, model, profile, goals, debts)
        : null,
    [delayedCounterpart, model, profile, goals, debts]
  );

  const runSimulationQuery = async (customText?: string) => {
    const query = (customText ?? promptInput).trim();
    if (!query || analyzing) return;
    setPromptInput(query);
    setAnalyzeStatus(null);
    setUsedFallbackNotice(null);
    setSavedNotice(null);
    setAppliedNotice(null);
    setEditedScenario(null);
    setDelayedCounterpart(null);

    const fastLocal = parseWhatIfPromptLocally(query, model, recurringPayments, debts, profile);
    setAnalyzing(true);
    try {
      const ctx = buildFinancialContextForAI(profile, transactions, recurringPayments, goals, model, debts);
      const aiResp = await apiPost<Partial<WhatIfStructuredScenario>>('/api/ai/parse-whatif', {
        promptText: query,
        financialContext: ctx,
      });
      const normalized = normalizeScenario({ ...aiResp, title: query }, baseIncome);
      setParsedScenario(normalized);
      if (!normalized.clarificationNeeded && normalized.events.length > 0 && normalized.missingAssumptions.length > 0) {
        setShowAssumptionsEditor(true);
      }
    } catch {
      if (fastLocal) {
        setParsedScenario(fastLocal);
        setUsedFallbackNotice(
          'Analyzed with ClearBalance deterministic financial engine (live AI parser unavailable — calculations remain exact).'
        );
      } else {
        setAnalyzeStatus(
          'Could not parse that query automatically. Try adding a clear amount, percentage, or duration.'
        );
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmitClarification = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clarificationReply.trim()) return;
    const combined = `${promptInput.trim()} — ${clarificationReply.trim()}`;
    setClarificationReply('');
    runSimulationQuery(combined);
  };

  const updateActiveForEdit = (updater: (curr: WhatIfStructuredScenario) => WhatIfStructuredScenario) => {
    const baseCopy: WhatIfStructuredScenario = {
      ...activeScenario,
      events: activeScenario.events.map((ev) => ({ ...ev })),
    };
    const next = updater(baseCopy);
    setEditedScenario(normalizeScenario(next, baseIncome));
    setSavedNotice(null);
  };

  const handleEventFieldChange = (
    eventId: string,
    field: keyof ScenarioEventItem,
    value: string | number | boolean
  ) => {
    updateActiveForEdit((curr) => ({
      ...curr,
      events: curr.events.map((ev) => (ev.id === eventId ? { ...ev, [field]: value } : ev)),
    }));
  };

  const handleAddBlankEvent = () => {
    updateActiveForEdit((curr) => ({
      ...curr,
      clarificationNeeded: false,
      events: [
        ...curr.events,
        {
          id: `custom_ev_${Date.now()}`,
          label: 'Custom Monthly Adjustment',
          kind: 'expense_delta',
          startMonth: 1,
          durationMonths: 999,
          monthlyAmount: -2000,
          percentage: 0,
          oneTimeAmount: 0,
          loanPrincipal: 0,
          loanApr: 9.5,
          loanTenureMonths: 36,
          category: 'General',
          recurring: true,
        },
      ],
    }));
  };

  const handleRemoveEvent = (eventId: string) => {
    updateActiveForEdit((curr) => ({
      ...curr,
      events: curr.events.filter((ev) => ev.id !== eventId),
    }));
  };

  const handleSaveScenario = async () => {
    if (!user || activeScenario.clarificationNeeded) return;
    setSaving(true);
    setSavedNotice(null);
    try {
      const titleToSave = (customSaveTitle || projection.scenario.title).trim().slice(0, 120);
      const sign = projection.monthlySavingsImpact >= 0 ? '+' : '';
      const scenarioJson = serializeScenarioForStorage({ ...activeScenario, title: titleToSave });
      await saveSimulationScenario(user.uid, {
        kind: 'what_if',
        title: titleToSave,
        summary: `${sign}${formatCurrency(projection.monthlySavingsImpact, currency)}/mo · ${projection.horizonMonths}m net ${projection.horizonNetImpact >= 0 ? '+' : ''}${formatCurrency(projection.horizonNetImpact, currency)} · Runway ${projection.runwayAfterMonths} mos · Health ${projection.healthScoreBefore}→${projection.healthScoreAfter}`,
        monthlyDelta: projection.monthlySavingsImpact,
        savingsImpact: projection.horizonNetImpact,
        runwayMonths: projection.runwayAfterMonths,
        goalDelayMonths: -projection.goalMonthsSaved,
        scenarioJson,
      });
      setSavedNotice(`Saved "${titleToSave}" with full assumptions & events.`);
    } finally {
      setSaving(false);
    }
  };

  const handleRenameSubmit = async (sc: SavedScenario) => {
    if (!user || !renameText.trim()) return;
    const newTitle = renameText.trim().slice(0, 120);
    let updatedJson = sc.scenarioJson;
    if (sc.scenarioJson) {
      const parsed = deserializeSavedScenario(sc.scenarioJson, sc.title, baseIncome);
      if (parsed) {
        updatedJson = serializeScenarioForStorage({ ...parsed, title: newTitle });
      }
    }
    await updateSavedScenario(user.uid, sc.id, {
      title: newTitle,
      ...(updatedJson ? { scenarioJson: updatedJson } : {}),
    });
    setRenamingId(null);
    setRenameText('');
  };

  const handleRevisitScenario = (sc: SavedScenario) => {
    const restored = deserializeSavedScenario(sc.scenarioJson, sc.title, baseIncome);
    if (restored) {
      setPromptInput(sc.title);
      setParsedScenario(restored);
      setEditedScenario(restored);
      setShowAssumptionsEditor(true);
    } else {
      setPromptInput(sc.title);
      setEditedScenario(null);
      setParsedScenario(null);
    }
    setSavedNotice(null);
    setAppliedNotice(null);
  };

  const handleConfirmApplyToPlan = async () => {
    if (!user || !profile) return;
    setApplyingPlan(true);
    try {
      const updates: Partial<{
        monthlyIncome: number;
        fixedExpenses: number;
        emergencyFund: number;
      }> = {};

      // Only apply immediate permanent profile changes explicitly verified by projection
      if (projection.projectedIncome !== (profile.monthlyIncome ?? 0) && projection.projectedIncome > 0) {
        updates.monthlyIncome = projection.projectedIncome;
      }

      const fixedDelta = activeScenario.events
        .filter((e) => e.startMonth === 1 && e.kind === 'expense_delta' && e.category === 'Rent & Bills')
        .reduce((s, e) => s + e.monthlyAmount, 0);
      if (fixedDelta !== 0 || projection.newLoanMonthlyEmi > 0) {
        updates.fixedExpenses = Math.max(0, (profile.fixedExpenses ?? 0) + fixedDelta + projection.newLoanMonthlyEmi);
      }

      const immediateOneTime = activeScenario.events
        .filter((e) => e.startMonth === 1 && e.kind === 'one_time_outflow')
        .reduce((s, e) => s + e.oneTimeAmount, 0);
      if (immediateOneTime > 0) {
        updates.emergencyFund = Math.max(0, (profile.emergencyFund ?? 0) - immediateOneTime);
      }

      if (Object.keys(updates).length > 0) {
        await updateUserProfile(user.uid, updates);
      }

      // Add any simulated new loan to Debt Planner if user confirmed
      const loanEvents = activeScenario.events.filter((e) => e.kind === 'loan_addition' && e.loanPrincipal > 0);
      for (const loanEv of loanEvents) {
        const emi = computeLoanEmi(loanEv.loanPrincipal, loanEv.loanApr, loanEv.loanTenureMonths);
        await addDebtAccount(user.uid, {
          name: loanEv.label.slice(0, 80),
          lender: 'Planned Financing',
          principal: loanEv.loanPrincipal,
          outstandingBalance: loanEv.loanPrincipal,
          interestRateApr: loanEv.loanApr,
          emiAmount: emi,
          minimumPayment: emi,
          dueDay: 5,
          paymentsMade: 0,
          status: 'active',
        });
      }

      await saveProfileSnapshot(user.uid, {
        label: `Applied What-If: ${activeScenario.title.slice(0, 70)}`,
        monthlyIncome: projection.projectedIncome,
        monthlyExpenses: projection.projectedExpenses,
        savingsRate:
          projection.projectedIncome > 0
            ? Math.round((projection.projectedMonthlySavings / projection.projectedIncome) * 100)
            : 0,
        healthScore: projection.healthScoreAfter,
        netBalance: projection.projectedBalanceHorizon,
      });

      setApplyModalOpen(false);
      setAppliedNotice('Applied confirmed scenario changes to your Financial Plan & Twin history.');
    } finally {
      setApplyingPlan(false);
    }
  };

  const whatIfSaved = savedScenarios.filter((s) => s.kind === 'what_if');
  const comparedSaved = whatIfSaved.filter((s) => compareIds.includes(s.id));

  const comparedColumns = useMemo(() => {
    const cols: Array<{
      id: string;
      badge: string;
      title: string;
      result: WhatIfProjectionResult;
      assumptions: string;
    }> = [
      {
        id: 'active',
        badge: 'Active Scenario',
        title: activeScenario.title,
        result: projection,
        assumptions:
          activeScenario.assumptionsUsed.slice(0, 2).join(' ') ||
          `${activeScenario.events.length} event(s), ${activeScenario.horizonMonths}m horizon`,
      },
    ];

    if (delayedCounterpart && delayedProjection) {
      cols.push({
        id: 'delayed_1y',
        badge: 'Wait 1 Year (+12m)',
        title: delayedCounterpart.title,
        result: delayedProjection,
        assumptions: `Starts after 12-month delay over ${delayedCounterpart.horizonMonths}m`,
      });
    }

    for (const sc of comparedSaved.slice(0, delayedCounterpart ? 1 : 2)) {
      const restored =
        deserializeSavedScenario(sc.scenarioJson, sc.title, baseIncome) ??
        parseWhatIfPromptLocally(sc.title, model, recurringPayments, debts, profile) ??
        normalizeScenario({ title: sc.title }, baseIncome);
      const res = computeWhatIfProjection(restored, model, profile, goals, debts);
      cols.push({
        id: sc.id,
        badge: 'Saved Scenario',
        title: sc.title,
        result: res,
        assumptions:
          restored.assumptionsUsed.slice(0, 2).join(' ') ||
          sc.summary,
      });
    }
    return cols;
  }, [activeScenario, projection, delayedCounterpart, delayedProjection, comparedSaved, baseIncome, model, recurringPayments, debts, profile, goals]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  return (
    <div className="space-y-5">
      {/* 1. Conversational Scenario Header & Baseline Strip */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#DCE6D0] text-[#5A7B41] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#3B281B]">Universal What-If Simulation Engine</h2>
              <p className="text-xs text-[#6B5342]">
                Ask any financial question—single change, multi-phase life shift, vehicle loan, debt avalanche, or retirement plan.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowAssumptionsEditor((v) => !v)}
            >
              <Edit3 className="w-3.5 h-3.5" />
              {showAssumptionsEditor ? 'Hide Assumptions' : 'Adjust Assumptions'}
            </Button>
          </div>
        </div>

        {/* Real Financial Baseline Context Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] mb-4 text-xs">
          <div>
            <p className="text-[11px] text-[#7D6857]">Baseline Monthly Income</p>
            <p className="font-bold text-[#3B281B] tabular-nums mt-0.5">
              {formatCurrency(projection.baseIncome, currency)}
            </p>
            <p className="text-[10px] text-[#6B5342]">
              {model.expectedMonthlySalary > 0 ? 'Expected Profile Salary' : 'Actual Recorded Credits'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#7D6857]">Baseline Monthly Outflow</p>
            <p className="font-bold text-[#3B281B] tabular-nums mt-0.5">
              {formatCurrency(projection.baseExpenses, currency)}
            </p>
            <p className="text-[10px] text-[#6B5342]">
              {model.monthlyExpenses > 0 ? 'Active Month Spend' : 'Profile / Recurring Baseline'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#7D6857]">Emergency Fund</p>
            <p className="font-bold text-[#3B281B] tabular-nums mt-0.5">
              {formatCurrency(projection.emergencyFundBefore, currency)}
            </p>
            <p className="text-[10px] text-[#6B5342] tabular-nums">
              {projection.runwayBeforeMonths} months runway
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#7D6857]">Active Debt Accounts</p>
            <p className="font-bold text-[#3B281B] tabular-nums mt-0.5">
              {formatCurrency(projection.existingDebtTotal, currency)}
            </p>
            <p className="text-[10px] text-[#6B5342] tabular-nums">
              {debts.filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0).length} Debt Planner account(s)
            </p>
          </div>
        </div>

        {/* Conversational NL Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSimulationQuery();
          }}
          className="space-y-3"
        >
          <label htmlFor="whatif-prompt" className="block text-xs font-semibold text-[#5A3E2B]">
            Describe your scenario in plain language
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-start">
            <textarea
              id="whatif-prompt"
              rows={2}
              value={promptInput}
              onChange={(e) => {
                setPromptInput(e.target.value);
                setEditedScenario(null);
                setSavedNotice(null);
                setAppliedNotice(null);
                setAnalyzeStatus(null);
              }}
              placeholder='e.g., "If I lose my job for four months, spend ₹20,000 on relocation and then get a new job with a 15% lower salary"'
              className="flex-1 px-4 py-2.5 rounded-xl bg-[#F4EFE4] border border-[#CFC3AE] text-sm font-medium text-[#3B281B] focus:outline-none focus:border-[#5A3E2B] resize-y"
            />
            <Button
              type="submit"
              variant="walnut"
              disabled={analyzing || !promptInput.trim()}
              className="sm:py-3"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Simulate Scenario
                </>
              )}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#7D6857] mr-1">Examples:</span>
            {EXAMPLE_PROMPTS.map((example) => {
              const selected = promptInput.trim().toLowerCase() === example.toLowerCase();
              return (
                <button
                  key={example}
                  type="button"
                  onClick={() => runSimulationQuery(example)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer text-left ${
                    selected
                      ? 'bg-[#5A3E2B] text-[#FAF6EC] border-[#5A3E2B]'
                      : 'bg-[#FAF6EC] text-[#5A3E2B] border-[#D8CCB7] hover:bg-[#E7DEC9]'
                  }`}
                >
                  {example}
                </button>
              );
            })}
          </div>
        </form>

        {usedFallbackNotice && (
          <div className="mt-4 p-3 rounded-xl bg-[#F7EAD7] border border-[#E2C291] text-xs text-[#6B421B]">
            {usedFallbackNotice}
          </div>
        )}
        {analyzeStatus && (
          <div className="mt-4 p-3 rounded-xl bg-[#F7E3DE] border border-[#D8A59B] text-xs text-[#7D2B1F]">
            {analyzeStatus}
          </div>
        )}
        {projection.dataLimitations.length > 0 && (
          <div className="mt-4 p-3 rounded-xl bg-[#EFE8DA] border border-[#DDD0BA] text-xs text-[#5A3E2B] space-y-1">
            <p className="font-semibold">Dataset Coverage Notes</p>
            {projection.dataLimitations.map((lim) => (
              <p key={lim}>· {lim}</p>
            ))}
          </div>
        )}
      </Card>

      {/* 2. Clarification Flow if Essential Terms Missing */}
      {activeScenario.clarificationNeeded && (
        <Card className="bg-[#F7EAD7] border-[#E2B778]">
          <div className="flex items-start gap-3">
            <HelpCircle className="w-5 h-5 text-[#D5851F] shrink-0 mt-0.5" />
            <div className="flex-1 space-y-3">
              <div>
                <h3 className="text-sm font-bold text-[#3B281B]">Clarification Needed to Model Accurately</h3>
                <p className="text-sm text-[#4A3424] mt-1">
                  {activeScenario.clarificationQuestion ||
                    'Please share the key amounts, duration, or financing terms so ClearBalance does not guess your numbers.'}
                </p>
              </div>

              <form onSubmit={handleSubmitClarification} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={clarificationReply}
                  onChange={(e) => setClarificationReply(e.target.value)}
                  placeholder='Add details, e.g., "₹8,00,000 car, ₹2,00,000 from savings, ₹6,00,000 loan at 9.5% for 5 years"'
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#D4C7B1] text-xs sm:text-sm text-[#3B281B] focus:outline-none focus:border-[#5A3E2B]"
                />
                <Button type="submit" variant="walnut" size="sm" disabled={!clarificationReply.trim() || analyzing}>
                  Apply Details & Simulate
                </Button>
              </form>

              {(activeScenario.suggestedClarifications ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {(activeScenario.suggestedClarifications ?? []).map((sug) => (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => runSimulationQuery(sug)}
                      className="px-3 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#D4C7B1] text-xs font-semibold text-[#5A3E2B] hover:bg-[#EDE5D6] cursor-pointer text-left"
                    >
                      {sug}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {/* 3. Interactive Inline Assumption & Event Editor */}
      {showAssumptionsEditor && (
        <Card className="bg-[#F3EDE0] border-[#D8CCB7]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-[#3B281B]">Interactive Assumptions & Event Timeline</h3>
              <p className="text-xs text-[#6B5342]">
                Adjust any duration, amount, rate, or horizon below—projections recalculate instantaneously.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={handleAddBlankEvent}>
                <Plus className="w-3.5 h-3.5" />
                Add Event
              </Button>
            </div>
          </div>

          {/* Global Horizon + Hypothetical Return/Inflation Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] mb-4">
            <div>
              <label className="block text-[11px] font-semibold text-[#5A3E2B] mb-1">
                Analysis Horizon (Months)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {HORIZON_PRESETS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => updateActiveForEdit((c) => ({ ...c, horizonMonths: h }))}
                    className={`px-2 py-1 rounded-md text-xs font-semibold border cursor-pointer tabular-nums ${
                      activeScenario.horizonMonths === h
                        ? 'bg-[#5A3E2B] text-[#FAF6EC] border-[#5A3E2B]'
                        : 'bg-[#F4EFE4] text-[#5A3E2B] border-[#D8CCB7]'
                    }`}
                  >
                    {h}m
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={360}
                  value={activeScenario.horizonMonths}
                  onChange={(e) =>
                    updateActiveForEdit((c) => ({
                      ...c,
                      horizonMonths: Math.min(360, Math.max(1, Number(e.target.value) || 12)),
                    }))
                  }
                  className="w-16 px-2 py-1 rounded-md bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-semibold text-[#3B281B] tabular-nums"
                  aria-label="Custom horizon months"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5A3E2B] mb-1">
                Hypothetical Annual Return % <span className="font-normal text-[#7D6857]">(not guaranteed)</span>
              </label>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={activeScenario.annualReturnRatePct}
                onChange={(e) =>
                  updateActiveForEdit((c) => ({
                    ...c,
                    annualReturnRatePct: Math.min(30, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-semibold text-[#3B281B] tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#5A3E2B] mb-1">
                Annual Expense Inflation % <span className="font-normal text-[#7D6857]">(optional)</span>
              </label>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={activeScenario.annualInflationRatePct}
                onChange={(e) =>
                  updateActiveForEdit((c) => ({
                    ...c,
                    annualInflationRatePct: Math.min(20, Math.max(0, Number(e.target.value) || 0)),
                  }))
                }
                className="w-full px-3 py-1.5 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-semibold text-[#3B281B] tabular-nums"
              />
            </div>
          </div>

          {/* Individual Event Cards */}
          {activeScenario.events.length === 0 ? (
            <p className="text-xs text-[#6B5342] py-2">
              No scenario events yet. Click &ldquo;Add Event&rdquo; above or describe your scenario in plain language.
            </p>
          ) : (
            <div className="space-y-3">
              {activeScenario.events.map((ev, index) => (
                <div
                  key={ev.id}
                  className="p-3.5 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <span className="text-[11px] font-bold text-[#7D6857] tabular-nums">
                        #{index + 1}
                      </span>
                      <input
                        type="text"
                        value={ev.label}
                        onChange={(e) => handleEventFieldChange(ev.id, 'label', e.target.value)}
                        className="flex-1 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-semibold text-[#3B281B]"
                        aria-label={`Event ${index + 1} label`}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={ev.kind}
                        onChange={(e) =>
                          handleEventFieldChange(ev.id, 'kind', e.target.value as ScenarioEventKind)
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-medium text-[#3B281B]"
                      >
                        {EVENT_KIND_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemoveEvent(ev.id)}
                        aria-label={`Remove ${ev.label}`}
                        className="p-1.5 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[10px] font-semibold text-[#7D6857]">Start Month</label>
                      <input
                        type="number"
                        min={1}
                        max={240}
                        value={ev.startMonth}
                        onChange={(e) =>
                          handleEventFieldChange(ev.id, 'startMonth', Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-semibold text-[#7D6857]">
                        Duration (999 = Ongoing)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={ev.durationMonths}
                        onChange={(e) =>
                          handleEventFieldChange(
                            ev.id,
                            'durationMonths',
                            Math.min(999, Math.max(1, Number(e.target.value) || 1))
                          )
                        }
                        className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                      />
                    </div>

                    {ev.kind === 'income_multiplier' && (
                      <div>
                        <label className="block text-[10px] font-semibold text-[#7D6857]">Income % Shift</label>
                        <input
                          type="number"
                          min={-100}
                          max={300}
                          value={ev.percentage}
                          onChange={(e) =>
                            handleEventFieldChange(ev.id, 'percentage', Number(e.target.value) || 0)
                          }
                          className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                        />
                      </div>
                    )}

                    {(ev.kind === 'expense_delta' ||
                      ev.kind === 'income_delta' ||
                      ev.kind === 'debt_extra_payment' ||
                      ev.kind === 'savings_contribution' ||
                      ev.kind === 'investment_contribution') && (
                      <div>
                        <label className="block text-[10px] font-semibold text-[#7D6857]">
                          Monthly Amount
                        </label>
                        <input
                          type="number"
                          value={ev.monthlyAmount}
                          onChange={(e) =>
                            handleEventFieldChange(ev.id, 'monthlyAmount', Number(e.target.value) || 0)
                          }
                          className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                        />
                      </div>
                    )}

                    {(ev.kind === 'one_time_outflow' || ev.kind === 'one_time_inflow') && (
                      <div>
                        <label className="block text-[10px] font-semibold text-[#7D6857]">
                          One-Time Amount
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={ev.oneTimeAmount}
                          onChange={(e) =>
                            handleEventFieldChange(
                              ev.id,
                              'oneTimeAmount',
                              Math.max(0, Number(e.target.value) || 0)
                            )
                          }
                          className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                        />
                      </div>
                    )}

                    {ev.kind === 'loan_addition' && (
                      <>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7D6857]">Loan Principal</label>
                          <input
                            type="number"
                            min={0}
                            value={ev.loanPrincipal}
                            onChange={(e) =>
                              handleEventFieldChange(
                                ev.id,
                                'loanPrincipal',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7D6857]">APR %</label>
                          <input
                            type="number"
                            min={0}
                            max={40}
                            step={0.1}
                            value={ev.loanApr}
                            onChange={(e) =>
                              handleEventFieldChange(
                                ev.id,
                                'loanApr',
                                Math.max(0, Number(e.target.value) || 0)
                              )
                            }
                            className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-[#7D6857]">Tenure (Mos)</label>
                          <input
                            type="number"
                            min={1}
                            max={360}
                            value={ev.loanTenureMonths}
                            onChange={(e) =>
                              handleEventFieldChange(
                                ev.id,
                                'loanTenureMonths',
                                Math.max(1, Number(e.target.value) || 12)
                              )
                            }
                            className="w-full mt-0.5 px-2.5 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-semibold tabular-nums"
                          />
                        </div>
                      </>
                    )}

                    <div>
                      <label className="block text-[10px] font-semibold text-[#7D6857]">Category</label>
                      <select
                        value={ev.category}
                        onChange={(e) =>
                          handleEventFieldChange(
                            ev.id,
                            'category',
                            e.target.value as TransactionCategory | 'General'
                          )
                        }
                        className="w-full mt-0.5 px-2 py-1 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] font-medium"
                      >
                        <option value="General">General</option>
                        <option value="Food & Dining">Food & Dining</option>
                        <option value="Rent & Bills">Rent & Bills</option>
                        <option value="Shopping">Shopping</option>
                        <option value="Travel">Travel</option>
                        <option value="Subscriptions">Subscriptions</option>
                        <option value="Salary">Salary</option>
                        <option value="Investments">Investments</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* 4. Comprehensive 6-Section Results */}
      {!activeScenario.clarificationNeeded && (
        <div className="space-y-5">
          {/* Section A: Scenario Summary & Assumptions */}
          <Card>
            <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
              <div className="space-y-1 max-w-3xl">
                <div className="flex items-center gap-2 text-xs font-bold text-[#5A7B41] uppercase tracking-wider">
                  <span>A. Scenario Summary</span>
                  <span>·</span>
                  <span>{projection.horizonMonths}-Month Horizon</span>
                </div>
                <h3 className="text-base sm:text-lg font-bold text-[#3B281B]">{activeScenario.title}</h3>
                <p className="text-sm text-[#4A3424] leading-relaxed">{activeScenario.interpretationNote}</p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDelayedCounterpart(shiftScenarioByMonths(activeScenario, 12))}
              >
                <Clock className="w-3.5 h-3.5" />
                Compare vs Wait 1 Year
              </Button>
            </div>

            {(activeScenario.assumptionsUsed.length > 0 || activeScenario.missingAssumptions.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4 text-xs">
                {activeScenario.assumptionsUsed.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3] space-y-1">
                    <p className="font-bold text-[#3B281B]">Assumptions Applied</p>
                    {activeScenario.assumptionsUsed.map((a) => (
                      <p key={a} className="text-[#4A3424]">· {a}</p>
                    ))}
                  </div>
                )}
                {activeScenario.missingAssumptions.length > 0 && (
                  <div className="p-3 rounded-xl bg-[#F7EAD7] border border-[#E2C291] space-y-1">
                    <p className="font-bold text-[#6B421B]">Defaulted Details (Editable Above)</p>
                    {activeScenario.missingAssumptions.map((m) => (
                      <p key={m} className="text-[#6B421B]">· {m}</p>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Section B: Financial Impact */}
            <div className="pt-2 border-t border-[#E6DCCB]">
              <p className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider mb-3">
                B. Financial Impact (Monthly & Cumulative)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[11px] font-medium text-[#6B5342]">Monthly Income</p>
                  <p className="text-lg font-bold text-[#3B281B] tabular-nums mt-1">
                    {formatCurrency(projection.projectedIncome, currency)}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums">
                    Current: {formatCurrency(projection.baseIncome, currency)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[11px] font-medium text-[#6B5342]">Monthly Expenses</p>
                  <p className="text-lg font-bold text-[#3B281B] tabular-nums mt-1">
                    {formatCurrency(projection.projectedExpenses, currency)}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums">
                    Current: {formatCurrency(projection.baseExpenses, currency)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[11px] font-medium text-[#6B5342]">Avg Monthly Cash Delta</p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-1 ${
                      projection.monthlySavingsImpact >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                    }`}
                  >
                    {projection.monthlySavingsImpact >= 0 ? '+' : ''}
                    {formatCurrency(projection.monthlySavingsImpact, currency)}/mo
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums">
                    Monthly net: {formatCurrency(projection.projectedMonthlySavings, currency)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[11px] font-medium text-[#6B5342]">
                    {projection.horizonMonths}-Mo Net Impact
                  </p>
                  <p
                    className={`text-lg font-bold tabular-nums mt-1 ${
                      projection.horizonNetImpact >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                    }`}
                  >
                    {projection.horizonNetImpact >= 0 ? '+' : ''}
                    {formatCurrency(projection.horizonNetImpact, currency)}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums">
                    12m net: {projection.annualCashImpact >= 0 ? '+' : ''}
                    {formatCurrency(projection.annualCashImpact, currency)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[11px] font-medium text-[#6B5342]">
                    Projected Balance ({projection.horizonMonths}m)
                  </p>
                  <p className="text-lg font-bold text-[#3B281B] tabular-nums mt-1">
                    {formatCurrency(projection.projectedBalanceHorizon, currency)}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums">
                    Baseline: {formatCurrency(projection.baselineBalanceHorizon, currency)}
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {/* Section C & Section D Side-by-Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Section C: Financial Resilience */}
            <Card>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#5A7B41]" />
                  C. Financial Resilience &amp; Debt Impact
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                    projection.riskLevel === 'high'
                      ? 'bg-[#F7E3DE] text-[#962D1F]'
                      : projection.riskLevel === 'moderate'
                        ? 'bg-[#F7EAD7] text-[#9A5B13]'
                        : 'bg-[#E4EEDB] text-[#3F592B]'
                  }`}
                >
                  {projection.riskLevel} Risk
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs mb-3">
                <div className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[#6B5342]">Emergency Fund Trajectory</p>
                  <p className="text-base font-bold text-[#3B281B] tabular-nums mt-1">
                    {formatCurrency(projection.emergencyFundBefore, currency)} →{' '}
                    {formatCurrency(projection.emergencyFundAfter, currency)}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums mt-0.5">
                    Lowest point: {formatCurrency(projection.emergencyFundMin, currency)} · Runway{' '}
                    {projection.runwayBeforeMonths} → {projection.runwayAfterMonths} mos
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[#6B5342]">Financial Health Score</p>
                  <p className="text-base font-bold text-[#3B281B] tabular-nums mt-1">
                    {projection.healthScoreBefore} → {projection.healthScoreAfter}/100
                  </p>
                  <p
                    className={`text-[11px] font-semibold tabular-nums mt-0.5 ${
                      projection.healthScoreDelta >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                    }`}
                  >
                    {projection.healthScoreDelta > 0
                      ? `+${projection.healthScoreDelta} pts improvement`
                      : projection.healthScoreDelta < 0
                        ? `${projection.healthScoreDelta} pts reduction`
                        : 'Score unchanged'}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[#6B5342]">Existing Debt Paydown</p>
                  <p className="text-base font-bold text-[#3B281B] tabular-nums mt-1">
                    {formatCurrency(projection.existingDebtPaidDownScenario, currency)} paid
                  </p>
                  <p className="text-[11px] text-[#5A7B41] tabular-nums mt-0.5">
                    {projection.existingDebtInterestSaved > 0
                      ? `Saves ~${formatCurrency(projection.existingDebtInterestSaved, currency)} interest`
                      : `${formatCurrency(projection.existingDebtRemainingAfter, currency)} remaining`}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3]">
                  <p className="text-[#6B5342]">New Loan Obligation</p>
                  <p className="text-base font-bold text-[#3B281B] tabular-nums mt-1">
                    {projection.newLoanMonthlyEmi > 0
                      ? `${formatCurrency(projection.newLoanMonthlyEmi, currency)}/mo`
                      : 'None'}
                  </p>
                  <p className="text-[11px] text-[#7D6857] tabular-nums mt-0.5">
                    {projection.newLoanPrincipal > 0
                      ? `Principal ${formatCurrency(projection.newLoanPrincipal, currency)} · Interest ${formatCurrency(projection.newLoanTotalInterest, currency)}`
                      : `Total debt at horizon: ${formatCurrency(projection.totalDebtAfterHorizon, currency)}`}
                  </p>
                </div>
              </div>

              {projection.riskIndicators.length > 0 && (
                <div className="p-3 rounded-xl bg-[#F7E3DE] border border-[#D8A59B] space-y-1 text-xs text-[#7D2B1F]">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Risk &amp; Shortfall Warnings
                  </p>
                  {projection.riskIndicators.map((w) => (
                    <p key={w}>· {w}</p>
                  ))}
                </div>
              )}
            </Card>

            {/* Section D: Goal Impact */}
            <Card>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-[#D5851F]" />
                  D. Financial Goal Impact ({projection.goalImpacts.length})
                </h3>
              </div>

              {projection.goalImpacts.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3] text-xs text-[#6B5342]">
                  No financial goals created yet. Add a target in the Goals page to track acceleration or delays across every simulation.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {projection.goalImpacts.map((g) => (
                    <div
                      key={g.id}
                      className="p-3 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-[#3B281B] truncate">{g.title}</p>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              g.status === 'accelerated' || g.status === 'completed'
                                ? 'bg-[#E4EEDB] text-[#3F592B]'
                                : g.status === 'achievable'
                                  ? 'bg-[#EFE8DA] text-[#5A3E2B]'
                                  : g.status === 'delayed'
                                    ? 'bg-[#F7EAD7] text-[#9A5B13]'
                                    : 'bg-[#F7E3DE] text-[#962D1F]'
                            }`}
                          >
                            {g.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B5342] mt-0.5 tabular-nums">
                          {formatCurrency(g.savedAmount, currency)} / {formatCurrency(g.targetAmount, currency)} · Original:{' '}
                          {g.originalTargetDate} → New: <strong>{g.projectedCompletionDate}</strong>
                        </p>
                      </div>
                      <div className="text-left sm:text-right shrink-0 tabular-nums">
                        <p
                          className={`font-bold ${
                            g.delayMonths < 0
                              ? 'text-[#5A7B41]'
                              : g.delayMonths > 0
                                ? 'text-[#B4532A]'
                                : 'text-[#5A3E2B]'
                          }`}
                        >
                          {g.delayMonths < 0
                            ? `${Math.abs(g.delayMonths)}m earlier`
                            : g.delayMonths > 0
                              ? `+${g.delayMonths}m delayed`
                              : 'On schedule'}
                        </p>
                        {g.additionalMonthlyNeeded > 0 && (
                          <p className="text-[10px] text-[#7D6857]">
                            Needs +{formatCurrency(g.additionalMonthlyNeeded, currency)}/mo to stay on date
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Section E: Time-Based Projections (1, 3, 6, 12, 24 Months + Chart) */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-[#5A7B41]" />
                E. Time-Based Projections (1, 3, 6, 12, 24 Months &amp; Horizon)
              </h3>
              {projection.projectedInvestmentValue > 0 && (
                <span className="text-xs font-semibold text-[#5A7B41] tabular-nums">
                  Projected Portfolio ({activeScenario.annualReturnRatePct}% hypothetical):{' '}
                  {formatCurrency(projection.projectedInvestmentValue, currency)}
                </span>
              )}
            </div>

            <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3] mb-4">
              <TrajectorySvgChart series={projection.monthlySeries} currency={currency} />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#DDD2BE] text-[#6B5342] font-semibold">
                    <th className="py-2 pr-3">Checkpoint</th>
                    <th className="py-2 px-3">Scenario Income</th>
                    <th className="py-2 px-3">Scenario Outflow</th>
                    <th className="py-2 px-3">Monthly Net</th>
                    <th className="py-2 px-3">Scenario Balance</th>
                    <th className="py-2 px-3">vs Baseline</th>
                    <th className="py-2 px-3">Emergency Fund</th>
                    <th className="py-2 pl-3">Total Debt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0CE] tabular-nums">
                  {projection.checkpoints.map((cp) => (
                    <tr key={cp.monthIndex} className="hover:bg-[#F3EDE0]/60">
                      <td className="py-2.5 pr-3 font-bold text-[#3B281B]">
                        {cp.monthIndex} mo ({cp.label})
                      </td>
                      <td className="py-2.5 px-3 text-[#3B281B]">
                        {formatCurrency(cp.scenarioIncome, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-[#3B281B]">
                        {formatCurrency(cp.scenarioExpenses, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold ${
                          cp.scenarioNetCashFlow >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                        }`}
                      >
                        {cp.scenarioNetCashFlow >= 0 ? '+' : ''}
                        {formatCurrency(cp.scenarioNetCashFlow, currency)}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-[#3B281B]">
                        {formatCurrency(cp.scenarioBalance, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 font-semibold ${
                          cp.cumulativeNetDifference >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                        }`}
                      >
                        {cp.cumulativeNetDifference >= 0 ? '+' : ''}
                        {formatCurrency(cp.cumulativeNetDifference, currency)}
                      </td>
                      <td className="py-2.5 px-3 text-[#4A3424]">
                        {formatCurrency(cp.emergencyFundRemaining, currency)}
                      </td>
                      <td className="py-2.5 pl-3 text-[#4A3424]">
                        {formatCurrency(cp.debtRemaining, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Section F: Practical Recommendations, Calculation Explanation & Plan Actions */}
          <Card>
            <p className="text-xs font-bold text-[#5A3E2B] uppercase tracking-wider mb-3">
              F. Personalized Recommendations &amp; Model Actions
            </p>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
              <div className="p-3.5 rounded-xl bg-[#EFE8DA] border border-[#DDD0BA] space-y-1.5 text-xs">
                <p className="font-bold text-[#3B281B]">Practical Next Steps</p>
                {projection.recommendations.map((rec) => (
                  <p key={rec} className="text-[#4A3424] leading-relaxed">
                    · {rec}
                  </p>
                ))}
              </div>
              <div className="p-3.5 rounded-xl bg-[#F4EFE4] border border-[#DFD5C3] space-y-1.5 text-xs">
                <p className="font-bold text-[#3B281B]">How ClearBalance Calculated This</p>
                <p className="text-[#4A3424] leading-relaxed">{projection.calculationExplanation}</p>
                {projection.consequences.length > 0 && (
                  <div className="pt-1.5 border-t border-[#E2D8C6] space-y-1">
                    {projection.consequences.map((c) => (
                      <p key={c} className="text-[#5A3E2B]">
                        · {c}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {savedNotice && (
              <div className="mb-4 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{savedNotice}</span>
              </div>
            )}

            {appliedNotice && (
              <div className="mb-4 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{appliedNotice}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E6DCCB]">
              <div className="flex-1 flex items-center gap-2">
                <label htmlFor="save-scenario-name" className="text-xs font-semibold text-[#5A3E2B] shrink-0">
                  Scenario Name:
                </label>
                <input
                  id="save-scenario-name"
                  type="text"
                  value={customSaveTitle}
                  onChange={(e) => setCustomSaveTitle(e.target.value)}
                  maxLength={120}
                  className="flex-1 max-w-md px-3 py-1.5 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-xs font-medium text-[#3B281B]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setApplyModalOpen(true)}
                  disabled={!user || !profile}
                >
                  <CalendarClock className="w-4 h-4" />
                  Apply to Financial Plan
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={handleSaveScenario}
                  disabled={saving || !user}
                >
                  <span>{saving ? 'Saving...' : 'Save Scenario'}</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* 5. Side-by-Side Multi-Scenario Comparison */}
      {(comparedColumns.length > 1) && (
        <Card className="bg-[#EFE8DA]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-base font-bold text-[#3B281B] flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-[#5A7B41]" />
              Side-by-Side Scenario Comparison
            </h3>
            <button
              type="button"
              onClick={() => {
                setCompareIds([]);
                setDelayedCounterpart(null);
              }}
              className="text-xs font-semibold text-[#6B5342] hover:underline cursor-pointer"
            >
              Clear comparison
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse bg-[#FAF6EC] rounded-xl overflow-hidden border border-[#DDD3C0]">
              <thead>
                <tr className="border-b border-[#DDD3C0] bg-[#F3EDE0]">
                  <th className="p-3 text-[#6B5342] font-semibold w-44">Metric</th>
                  {comparedColumns.map((col) => (
                    <th key={col.id} className="p-3">
                      <span className="block text-[10px] uppercase tracking-wider font-bold text-[#5A7B41]">
                        {col.badge}
                      </span>
                      <span className="block text-sm font-bold text-[#3B281B] mt-0.5 line-clamp-2">
                        {col.title}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE0CE] tabular-nums">
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Monthly Cash-Flow Impact</td>
                  {comparedColumns.map((col) => (
                    <td
                      key={col.id}
                      className={`p-3 font-bold ${
                        col.result.monthlySavingsImpact >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                      }`}
                    >
                      {col.result.monthlySavingsImpact >= 0 ? '+' : ''}
                      {formatCurrency(col.result.monthlySavingsImpact, currency)}/mo
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Net Cumulative Impact (Horizon)</td>
                  {comparedColumns.map((col) => (
                    <td
                      key={col.id}
                      className={`p-3 font-bold ${
                        col.result.horizonNetImpact >= 0 ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                      }`}
                    >
                      {col.result.horizonNetImpact >= 0 ? '+' : ''}
                      {formatCurrency(col.result.horizonNetImpact, currency)} ({col.result.horizonMonths}m)
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Emergency Fund &amp; Runway</td>
                  {comparedColumns.map((col) => (
                    <td key={col.id} className="p-3 text-[#3B281B]">
                      {formatCurrency(col.result.emergencyFundAfter, currency)} ({col.result.runwayAfterMonths} mos)
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Debt &amp; EMI Impact</td>
                  {comparedColumns.map((col) => (
                    <td key={col.id} className="p-3 text-[#3B281B]">
                      {col.result.newLoanMonthlyEmi > 0
                        ? `+${formatCurrency(col.result.newLoanMonthlyEmi, currency)}/mo EMI · Debt ${formatCurrency(col.result.totalDebtAfterHorizon, currency)}`
                        : `Debt remaining ${formatCurrency(col.result.totalDebtAfterHorizon, currency)}`}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Goal Timeline Impact</td>
                  {comparedColumns.map((col) => (
                    <td key={col.id} className="p-3 text-[#3B281B]">
                      {col.result.primaryGoalTitle}:{' '}
                      <strong>
                        {col.result.goalMonthsSaved > 0
                          ? `${col.result.goalMonthsSaved}m earlier`
                          : col.result.goalMonthsSaved < 0
                            ? `${Math.abs(col.result.goalMonthsSaved)}m delayed`
                            : 'Unchanged'}
                      </strong>
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">12-Mo / 24-Mo Balance</td>
                  {comparedColumns.map((col) => (
                    <td key={col.id} className="p-3 text-[#3B281B] font-semibold">
                      {formatCurrency(col.result.projectedBalance12Mo, currency)} /{' '}
                      {formatCurrency(col.result.projectedBalance24Mo, currency)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="p-3 font-semibold text-[#5A3E2B]">Assumptions Used</td>
                  {comparedColumns.map((col) => (
                    <td key={col.id} className="p-3 text-[#6B5342] font-normal">
                      {col.assumptions}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* 6. Saved Scenarios List (Revisit, Rename, Compare, Delete) */}
      {whatIfSaved.length > 0 && (
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-base font-bold text-[#3B281B] flex items-center gap-2">
              <BookmarkCheck className="w-4 h-4 text-[#6E8F53]" />
              Saved What-If Scenarios (Revisit, Rename, or Compare up to 2)
            </h3>
          </div>
          <div className="divide-y divide-[#E2D8C6]">
            {whatIfSaved.map((sc) => {
              const isComparing = compareIds.includes(sc.id);
              const isRenaming = renamingId === sc.id;
              return (
                <div key={sc.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {isRenaming ? (
                    <div className="flex-1 flex items-center gap-2">
                      <input
                        type="text"
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        maxLength={120}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#F4EFE4] border border-[#CFC3AE] text-sm font-medium text-[#3B281B]"
                        autoFocus
                      />
                      <Button type="button" size="sm" variant="primary" onClick={() => handleRenameSubmit(sc)}>
                        <Check className="w-3.5 h-3.5" />
                        Save
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setRenamingId(null);
                          setRenameText('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleRevisitScenario(sc)}
                      className="text-left flex-1 hover:bg-[#F3EDE0] p-1.5 -m-1.5 rounded-lg transition-colors cursor-pointer"
                    >
                      <p className="text-sm font-bold text-[#3B281B]">{sc.title}</p>
                      <p className="text-xs text-[#6B5342] mt-0.5">{sc.summary}</p>
                    </button>
                  )}

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isRenaming && (
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(sc.id);
                          setRenameText(sc.title);
                        }}
                        aria-label={`Rename ${sc.title}`}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-[#D8CCB7] bg-[#FAF6EC] text-[#5A3E2B] hover:bg-[#EDE5D6] cursor-pointer"
                      >
                        Rename
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleCompare(sc.id)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                        isComparing
                          ? 'bg-[#87A96B] text-[#FAF6EC] border-[#6E8F53]'
                          : 'bg-[#FAF6EC] text-[#5A3E2B] border-[#D8CCB7] hover:bg-[#EDE5D6]'
                      }`}
                    >
                      {isComparing ? 'Comparing' : 'Compare'}
                    </button>
                    <button
                      type="button"
                      onClick={() => user && deleteSavedScenario(user.uid, sc.id)}
                      aria-label={`Delete ${sc.title}`}
                      className="p-2 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Explicit Confirmation Modal before updating real Firestore records */}
      <Modal
        open={applyModalOpen}
        onClose={() => !applyingPlan && setApplyModalOpen(false)}
        title="Confirm Applying Scenario to Actual Financial Plan"
      >
        <div className="space-y-4 text-xs sm:text-sm text-[#3B281B]">
          <p className="text-[#4A3424] leading-relaxed">
            Simulations never modify your real records automatically. Confirm below to update your live ClearBalance profile with this scenario&rsquo;s immediate parameters:
          </p>
          <div className="p-3.5 rounded-xl bg-[#FAF6EC] border border-[#DDD3C0] space-y-1.5 text-xs tabular-nums">
            <p>
              · <strong>Profile Monthly Income:</strong>{' '}
              {formatCurrency(profile?.monthlyIncome ?? 0, currency)} →{' '}
              <strong>{formatCurrency(projection.projectedIncome, currency)}</strong>
            </p>
            {(activeScenario.events.some(
              (e) => e.startMonth === 1 && e.kind === 'expense_delta' && e.category === 'Rent & Bills'
            ) ||
              projection.newLoanMonthlyEmi > 0) && (
              <p>
                · <strong>Fixed Monthly Expenses:</strong>{' '}
                {formatCurrency(profile?.fixedExpenses ?? 0, currency)} →{' '}
                <strong>
                  {formatCurrency(
                    Math.max(
                      0,
                      (profile?.fixedExpenses ?? 0) +
                        activeScenario.events
                          .filter((e) => e.startMonth === 1 && e.kind === 'expense_delta' && e.category === 'Rent & Bills')
                          .reduce((s, e) => s + e.monthlyAmount, 0) +
                        projection.newLoanMonthlyEmi
                    ),
                    currency
                  )}
                </strong>
              </p>
            )}
            <p>
              · <strong>Immediate Emergency Fund Adjustment:</strong>{' '}
              {formatCurrency(profile?.emergencyFund ?? 0, currency)} →{' '}
              <strong>
                {formatCurrency(
                  Math.max(
                    0,
                    (profile?.emergencyFund ?? 0) -
                      activeScenario.events
                        .filter((e) => e.startMonth === 1 && e.kind === 'one_time_outflow')
                        .reduce((s, e) => s + e.oneTimeAmount, 0)
                  ),
                  currency
                )}
              </strong>
            </p>
            {projection.newLoanPrincipal > 0 && (
              <p>
                · <strong>New Debt Account Added:</strong> {formatCurrency(projection.newLoanPrincipal, currency)}{' '}
                principal ({formatCurrency(projection.newLoanMonthlyEmi, currency)}/mo EMI)
              </p>
            )}
            <p>
              · <strong>Financial Twin Snapshot:</strong> Saves a checkpoint ({projection.healthScoreAfter}/100 health score)
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setApplyModalOpen(false)}
              disabled={applyingPlan}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="walnut"
              onClick={handleConfirmApplyToPlan}
              disabled={applyingPlan}
            >
              {applyingPlan ? 'Applying...' : 'Confirm & Apply to Plan'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
