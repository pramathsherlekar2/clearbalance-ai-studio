import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  History,
  Info,
  Loader2,
  PiggyBank,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { ApiError, apiPost } from '../../lib/apiClient';
import {
  BudgetAlertItem,
  BudgetIntelligenceResult,
  buildDeterministicBudgetAdvice,
  computeBudgetHistory,
  computeMonthlyBudgetSnapshot,
  computeUnusedBudgetFromPeriod,
  deduplicateNewAlerts,
  formatPeriodLabel,
  getCurrentPeriod,
  getPreviousPeriod,
  isValidBudgetPeriod,
  MonthlyBudgetSnapshot,
  validateBudgetInput,
} from '../../lib/budgetEngine';
import {
  addSpendingNudgeIfUnique,
  createMonthlyBudget,
  deleteMonthlyBudget,
  updateBudgetTriggeredAlerts,
  updateMonthlyBudget,
} from '../../lib/firestoreService';
import { formatCurrency } from '../../lib/formatters';
import {
  AppRoute,
  EXPENSE_CATEGORIES,
  MonthlyBudget,
  TransactionCategory,
} from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

interface SmartBudgetPlannerPageProps {
  onNavigate: (route: AppRoute, filterCategory?: TransactionCategory) => void;
}

function shiftPeriod(period: string, deltaMonths: number): string {
  if (!isValidBudgetPeriod(period)) return getCurrentPeriod();
  const [y, m] = period.split('-').map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function SmartBudgetPlannerPage({ onNavigate }: SmartBudgetPlannerPageProps) {
  const { user, profile, budgets, transactions, nudges } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [selectedPeriod, setSelectedPeriod] = useState<string>(() => getCurrentPeriod());

  // Create / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<MonthlyBudget | null>(null);
  const [formPeriod, setFormPeriod] = useState<string>(getCurrentPeriod());
  const [formOverallLimit, setFormOverallLimit] = useState<string>('');
  const [formCarryForward, setFormCarryForward] = useState<boolean>(false);
  const [formCategoryLimits, setFormCategoryLimits] = useState<Record<string, string>>({});
  const [formNotes, setFormNotes] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete Confirmation Modal
  const [deleteTarget, setDeleteTarget] = useState<MonthlyBudget | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Feedback Notice / Error
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Gemini Budget Intelligence State
  const [aiResult, setAiResult] = useState<BudgetIntelligenceResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  // Deduplication guard ref for Firestore alert updates in flight
  const alertSyncInFlightRef = useRef<Set<string>>(new Set());

  const snapshot = useMemo(
    () =>
      computeMonthlyBudgetSnapshot({
        period: selectedPeriod,
        budgets,
        transactions,
        currency,
      }),
    [selectedPeriod, budgets, transactions, currency]
  );

  const history = useMemo(
    () => computeBudgetHistory(budgets, transactions, currency),
    [budgets, transactions, currency]
  );

  const currentHistoryEntry = useMemo(
    () => history.find((h) => h.period === selectedPeriod) ?? null,
    [history, selectedPeriod]
  );

  const budgetsByPeriod = useMemo(() => {
    const map = new Map<string, MonthlyBudget>();
    for (const b of budgets) map.set(b.period, b);
    return map;
  }, [budgets]);

  // Preview unused carry-forward from previous period for the modal period
  const previewCarryForwardAmount = useMemo(() => {
    const prev = getPreviousPeriod(formPeriod);
    if (!budgetsByPeriod.has(prev)) return 0;
    return computeUnusedBudgetFromPeriod(prev, budgetsByPeriod, transactions);
  }, [formPeriod, budgetsByPeriod, transactions]);

  // Reset AI insight output when switching period so suggestions never bleed across months
  useEffect(() => {
    setAiResult(null);
    setAiNotice(null);
  }, [selectedPeriod]);

  // Deduplicated Budget Threshold Alert Persistence (75%, 90%, 100%, >100%)
  useEffect(() => {
    if (!user || !snapshot.budget || snapshot.alerts.length === 0) return;
    const budget = snapshot.budget;
    const { newAlerts, nextTriggeredKeys } = deduplicateNewAlerts(
      snapshot.alerts,
      budget.triggeredAlerts ?? []
    );

    if (newAlerts.length === 0) return;

    const syncBatchKey = `${budget.id}:${nextTriggeredKeys.join('|')}`;
    if (alertSyncInFlightRef.current.has(syncBatchKey)) return;
    alertSyncInFlightRef.current.add(syncBatchKey);

    const runSync = async () => {
      try {
        await updateBudgetTriggeredAlerts(user.uid, budget.id, nextTriggeredKeys);

        if (profile?.notificationsEnabled !== false) {
          for (const alert of newAlerts) {
            const severity =
              alert.severity === 'critical' || alert.severity === 'warning' ? 'warning' : 'info';
            const nudgeTitle = `${alert.title} — ${
              alert.scope === 'overall' ? formatPeriodLabel(alert.period) : `${alert.scope} (${alert.period})`
            }`;
            await addSpendingNudgeIfUnique(
              user.uid,
              {
                title: nudgeTitle,
                category: alert.scope === 'overall' ? 'Monthly Budget' : alert.scope,
                message: alert.message,
                severity,
                deviationPercent: Math.max(0, alert.utilizationPct - 100),
                dismissed: false,
                read: false,
                relatedRoute: 'budgets',
              },
              nudges,
              true
            );
          }
        }
      } catch {
        // Non-blocking alert sync; UI alerts remain visible from deterministic evaluation
      }
    };

    void runSync();
  }, [user, snapshot.budget, snapshot.alerts, nudges, profile?.notificationsEnabled]);

  const openCreateModal = (prefillCategory?: { category: string; suggestedLimit: number }) => {
    setEditingBudget(null);
    setFormPeriod(selectedPeriod);
    const baselineSuggestion =
      (profile?.monthlyIncome ?? 0) > 0
        ? String(Math.round(profile!.monthlyIncome * 0.7))
        : snapshot.totalSpent > 0
          ? String(Math.round(snapshot.totalSpent * 1.15))
          : '';
    setFormOverallLimit(baselineSuggestion);
    setFormCarryForward(budgetsByPeriod.has(getPreviousPeriod(selectedPeriod)));
    const catDraft: Record<string, string> = {};
    for (const c of EXPENSE_CATEGORIES) {
      catDraft[c] = '';
    }
    if (prefillCategory && EXPENSE_CATEGORIES.includes(prefillCategory.category as TransactionCategory)) {
      catDraft[prefillCategory.category] = String(prefillCategory.suggestedLimit);
    }
    setFormCategoryLimits(catDraft);
    setFormNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (
    budget: MonthlyBudget,
    prefillCategory?: { category: string; suggestedLimit: number }
  ) => {
    setEditingBudget(budget);
    setFormPeriod(budget.period);
    setFormOverallLimit(String(budget.overallLimit));
    setFormCarryForward(Boolean(budget.carryForwardEnabled));
    const catDraft: Record<string, string> = {};
    for (const c of EXPENSE_CATEGORIES) {
      const existingVal = budget.categoryLimits?.[c];
      catDraft[c] = existingVal && existingVal > 0 ? String(existingVal) : '';
    }
    if (prefillCategory && EXPENSE_CATEGORIES.includes(prefillCategory.category as TransactionCategory)) {
      catDraft[prefillCategory.category] = String(prefillCategory.suggestedLimit);
    }
    setFormCategoryLimits(catDraft);
    setFormNotes(budget.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setFormError(null);
    setNotice(null);
    setActionError(null);

    const parsedOverall = Number(formOverallLimit);
    const parsedCategories: Partial<Record<TransactionCategory, number>> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      const raw = (formCategoryLimits[cat] ?? '').trim();
      if (raw !== '') {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0) {
          setFormError(`Please enter a valid non-negative number for ${cat}.`);
          return;
        }
        if (val > 0) {
          parsedCategories[cat] = Math.round(val);
        }
      }
    }

    const validation = validateBudgetInput({
      period: formPeriod,
      overallLimit: parsedOverall,
      categoryLimits: parsedCategories,
      existingBudgets: budgets,
      editingBudgetId: editingBudget?.id ?? null,
    });

    if (!validation.valid) {
      setFormError(validation.error ?? 'Invalid budget configuration.');
      return;
    }

    setSaving(true);
    try {
      const carryAmount = formCarryForward ? previewCarryForwardAmount : 0;
      if (editingBudget) {
        await updateMonthlyBudget(user.uid, editingBudget.id, {
          overallLimit: parsedOverall,
          categoryLimits: parsedCategories,
          carryForwardEnabled: formCarryForward,
          carryForwardAmount: carryAmount,
          notes: formNotes,
        });
        setNotice(`Updated monthly budget for ${formatPeriodLabel(editingBudget.period)}.`);
      } else {
        await createMonthlyBudget(user.uid, {
          period: formPeriod,
          overallLimit: parsedOverall,
          categoryLimits: parsedCategories,
          carryForwardEnabled: formCarryForward,
          carryForwardAmount: carryAmount,
          notes: formNotes,
        });
        setSelectedPeriod(formPeriod);
        setNotice(`Created monthly budget for ${formatPeriodLabel(formPeriod)}.`);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save monthly budget.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteTarget || deleting) return;
    setDeleting(true);
    setActionError(null);
    setNotice(null);
    try {
      await deleteMonthlyBudget(user.uid, deleteTarget.id);
      setNotice(`Deleted budget for ${formatPeriodLabel(deleteTarget.period)}.`);
      setDeleteTarget(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete monthly budget.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleGenerateAiIntelligence = async () => {
    if (aiLoading) return;
    setAiLoading(true);
    setAiNotice(null);

    const payload = {
      currency,
      period: snapshot.period,
      periodLabel: snapshot.periodLabel,
      hasBudget: Boolean(snapshot.budget),
      baseLimit: snapshot.baseLimit,
      carryForwardApplied: snapshot.carryForwardApplied,
      effectiveLimit: snapshot.effectiveLimit,
      totalSpent: snapshot.totalSpent,
      remainingBudget: snapshot.remainingBudget,
      utilizationPct: snapshot.utilizationPct,
      recordedTransactionsCount: snapshot.transactionCount,
      monthlyIncomeBaseline: profile?.monthlyIncome ?? 0,
      fixedExpensesBaseline: profile?.fixedExpenses ?? 0,
      categories: snapshot.categoryProgress
        .filter((c) => c.hasExplicitBudget || c.spentAmount > 0)
        .map((c) => ({
          category: c.category,
          budgetLimit: c.limitAmount,
          actualSpent: c.spentAmount,
          utilizationPct: c.utilizationPct,
        })),
      previousMonthComparison: currentHistoryEntry
        ? {
            previousPeriod: currentHistoryEntry.previousPeriod,
            previousPeriodSpent: currentHistoryEntry.previousPeriodSpent,
            delta: currentHistoryEntry.monthOverMonthDelta,
            deltaPct: currentHistoryEntry.monthOverMonthDeltaPct,
            topCategoryChanges: currentHistoryEntry.categoryChanges.slice(0, 5),
          }
        : null,
    };

    try {
      const response = await apiPost<BudgetIntelligenceResult>('/api/ai/budget-intelligence', {
        budgetContext: payload,
      });
      setAiResult({
        ...response,
        source: 'gemini',
      });
    } catch (err) {
      const fallback = buildDeterministicBudgetAdvice({
        snapshot,
        historyEntry: currentHistoryEntry,
        profile,
      });
      setAiResult(fallback);
      const reason =
        err instanceof ApiError ? err.message : 'Gemini service is currently unavailable';
      setAiNotice(
        `${reason}. Showing deterministic budget guidance computed locally from your verified ledger.`
      );
    } finally {
      setAiLoading(false);
    }
  };

  const formCategoryTotal = useMemo(() => {
    let sum = 0;
    for (const cat of EXPENSE_CATEGORIES) {
      const n = Number(formCategoryLimits[cat]);
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return sum;
  }, [formCategoryLimits]);

  const statusColors = (status: MonthlyBudgetSnapshot['overallStatus']) => {
    if (status === 'overspent') {
      return {
        bar: 'bg-[#B44634]',
        badge: 'bg-[#F9E4DF] text-[#7D2B1D] border-[#D99B8C]',
        label: 'Overspent (>100%)',
      };
    }
    if (status === 'exhausted_100') {
      return {
        bar: 'bg-[#B44634]',
        badge: 'bg-[#F9E4DF] text-[#7D2B1D] border-[#D99B8C]',
        label: 'Exhausted (100%)',
      };
    }
    if (status === 'high_90') {
      return {
        bar: 'bg-[#D5851F]',
        badge: 'bg-[#F6E9D2] text-[#8E5311] border-[#E0C38E]',
        label: 'High Alert (90%+)',
      };
    }
    if (status === 'approaching_75') {
      return {
        bar: 'bg-[#D5851F]',
        badge: 'bg-[#FBF3E2] text-[#8E5311] border-[#E8D0A3]',
        label: 'Approaching (75%+)',
      };
    }
    return {
      bar: 'bg-[#87A96B]',
      badge: 'bg-[#E4EEDB] text-[#3F592B] border-[#9BB983]',
      label: 'On Track',
    };
  };

  const overallColors = statusColors(snapshot.overallStatus);
  const maxChartValue = useMemo(() => {
    const relevant = snapshot.categoryProgress.filter(
      (c) => c.hasExplicitBudget || c.spentAmount > 0
    );
    return Math.max(1, ...relevant.map((c) => Math.max(c.limitAmount, c.spentAmount)));
  }, [snapshot.categoryProgress]);

  const activeChartCategories = useMemo(
    () => snapshot.categoryProgress.filter((c) => c.hasExplicitBudget || c.spentAmount > 0),
    [snapshot.categoryProgress]
  );

  return (
    <div className="space-y-5">
      {/* Top Toolbar: Period Selector & Budget Controls */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
                <PiggyBank className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-[#3B281B]">
                  Smart Budget Planner — {snapshot.periodLabel}
                </h2>
                <p className="text-xs text-[#6B5342]">
                  Plan monthly limits, track live expense progress, catch threshold alerts, and compare month-over-month history.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Period Navigation */}
            <div className="inline-flex items-center rounded-xl bg-[#F3EDE0] border border-[#D8CCB7] p-1">
              <button
                type="button"
                onClick={() => setSelectedPeriod((p) => shiftPeriod(p, -1))}
                aria-label="Previous month"
                className="p-1.5 rounded-lg text-[#5A3E2B] hover:bg-[#E5DAC6] cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="flex items-center gap-1.5 px-2">
                <Calendar className="w-3.5 h-3.5 text-[#5A3E2B]" />
                <input
                  type="month"
                  value={selectedPeriod}
                  onChange={(e) => {
                    if (isValidBudgetPeriod(e.target.value)) {
                      setSelectedPeriod(e.target.value);
                    }
                  }}
                  aria-label="Select budget month"
                  className="bg-transparent text-xs font-semibold text-[#3B281B] focus:outline-none cursor-pointer"
                />
              </div>
              <button
                type="button"
                onClick={() => setSelectedPeriod((p) => shiftPeriod(p, 1))}
                aria-label="Next month"
                className="p-1.5 rounded-lg text-[#5A3E2B] hover:bg-[#E5DAC6] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {snapshot.budget ? (
              <>
                <Button
                  variant="walnut"
                  size="sm"
                  onClick={() => openEditModal(snapshot.budget!)}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Budget
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setDeleteTarget(snapshot.budget!)}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </Button>
              </>
            ) : (
              <Button variant="primary" size="sm" onClick={() => openCreateModal()}>
                <Plus className="w-4 h-4" />
                Create Monthly Budget
              </Button>
            )}
          </div>
        </div>

        {/* Quick Period Chips for Existing Budgets */}
        {budgets.length > 0 && (
          <div className="mt-3 pt-3 border-t border-[#E6DEC9] flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-[#7D6857]">Saved periods:</span>
            {budgets.slice(0, 8).map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedPeriod(b.period)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  b.period === selectedPeriod
                    ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                    : 'bg-[#EDE5D6] text-[#5A3E2B] hover:bg-[#DFD3BE]'
                }`}
              >
                {formatPeriodLabel(b.period)}
              </button>
            ))}
          </div>
        )}

        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {actionError && (
          <div className="mt-3 p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}
      </Card>

      {/* No Budget Defined Empty State */}
      {!snapshot.budget ? (
        <Card>
          <EmptyState
            icon={<PiggyBank className="w-6 h-6" />}
            title={`No monthly budget set for ${snapshot.periodLabel}`}
            description={
              snapshot.transactionCount > 0
                ? `You have ${snapshot.transactionCount} recorded expense transaction(s) totaling ${formatCurrency(snapshot.totalSpent, currency)} in ${snapshot.periodLabel}. Create a monthly budget to monitor category progress and threshold alerts.`
                : `No expense transactions are recorded for ${snapshot.periodLabel} yet (actual spent: ${formatCurrency(0, currency)}). Create a monthly budget to start tracking your spending plan.`
            }
            action={
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <Button variant="primary" size="sm" onClick={() => openCreateModal()}>
                  <Plus className="w-4 h-4" />
                  Create {snapshot.periodLabel} Budget
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onNavigate('transactions')}>
                  View Transactions
                </Button>
              </div>
            }
          />
        </Card>
      ) : (
        <>
          {/* Zero Transaction Explanation Banner when budget exists but 0 expenses recorded */}
          {snapshot.transactionCount === 0 && (
            <div className="p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5A3E2B]">
              <div className="flex items-start gap-2.5">
                <Info className="w-4 h-4 text-[#D5851F] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Actual Spending: {formatCurrency(0, currency)}</strong> — No expense transactions are recorded in {snapshot.periodLabel} yet. Budget tracking automatically reflects your recorded ledger entries and never fabricates spending figures.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('transactions')}
                className="shrink-0"
              >
                Record Expense
              </Button>
            </div>
          )}

          {/* Budget Dashboard KPI Row */}
          <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryStatCard
              title="Total Monthly Budget"
              value={formatCurrency(snapshot.effectiveLimit, currency)}
              subtitle={
                snapshot.carryForwardApplied > 0
                  ? `${formatCurrency(snapshot.baseLimit, currency)} + ${formatCurrency(snapshot.carryForwardApplied, currency)} carry-forward`
                  : `Base monthly limit`
              }
              subtitleTone="neutral"
              iconBg="#5A3E2B"
              accent="sage"
              icon={<Wallet className="w-5 h-5" />}
            />

            <SummaryStatCard
              title="Total Amount Spent"
              value={formatCurrency(snapshot.totalSpent, currency)}
              subtitle={`${snapshot.transactionCount} expense(s) counted${
                snapshot.excludedTransactionCount > 0
                  ? ` · ${snapshot.excludedTransactionCount} income/transfer excluded`
                  : ''
              }`}
              subtitleTone="neutral"
              iconBg="#D5851F"
              accent="amber"
              icon={<TrendingUp className="w-5 h-5" />}
            />

            <SummaryStatCard
              title={snapshot.remainingBudget >= 0 ? 'Remaining Budget' : 'Overspent Amount'}
              value={formatCurrency(Math.abs(snapshot.remainingBudget), currency)}
              subtitle={
                snapshot.remainingBudget >= 0
                  ? 'Available before monthly cap'
                  : 'Above effective monthly limit'
              }
              subtitleTone={snapshot.remainingBudget >= 0 ? 'positive' : 'warning'}
              iconBg={snapshot.remainingBudget >= 0 ? '#7D9A62' : '#B44634'}
              accent={snapshot.remainingBudget >= 0 ? 'sage' : 'terracotta'}
              icon={<ShieldCheck className="w-5 h-5" />}
            />

            <SummaryStatCard
              title="Budget Utilization"
              value={`${snapshot.utilizationPct}%`}
              subtitle={overallColors.label}
              subtitleTone={snapshot.utilizationPct >= 75 ? 'warning' : 'positive'}
              iconBg={
                snapshot.utilizationPct > 100
                  ? '#B44634'
                  : snapshot.utilizationPct >= 75
                    ? '#D5851F'
                    : '#7D9A62'
              }
              accent={snapshot.utilizationPct >= 75 ? 'terracotta' : 'sage'}
              icon={<PiggyBank className="w-5 h-5" />}
            />
          </section>

          {/* Overall Progress Bar + Threshold Alerts */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7 flex flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-base font-bold text-[#3B281B]">
                      Monthly Spending Progress (Recorded Data)
                    </h3>
                    <p className="text-xs text-[#6B5342]">
                      Tracks all categorized expenses excluding Income, Salary, Transfers, and Investments.
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg border text-xs font-semibold ${overallColors.badge}`}
                  >
                    {overallColors.label}
                  </span>
                </div>

                {/* Progress Bar with 75%, 90%, 100% threshold markers */}
                <div className="relative pt-5 pb-2">
                  <div className="relative w-full h-4 rounded-full bg-[#E5DAC6] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${overallColors.bar}`}
                      style={{ width: `${Math.min(100, snapshot.utilizationPct)}%` }}
                    />
                  </div>
                  {[75, 90].map((mark) => (
                    <div
                      key={mark}
                      className="absolute top-0 bottom-0 flex flex-col items-center pointer-events-none"
                      style={{ left: `${mark}%` }}
                    >
                      <span className="text-[10px] font-semibold text-[#7D6857] -translate-x-1/2">
                        {mark}%
                      </span>
                      <div className="w-px h-5 bg-[#5A3E2B]/40 mt-0.5" />
                    </div>
                  ))}
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between text-xs text-[#5A3E2B] tabular-nums">
                  <span>
                    Spent: <strong>{formatCurrency(snapshot.totalSpent, currency)}</strong>
                  </span>
                  <span>
                    Effective Limit:{' '}
                    <strong>{formatCurrency(snapshot.effectiveLimit, currency)}</strong>
                  </span>
                </div>

                {snapshot.budget.notes && (
                  <p className="mt-3 text-xs text-[#6B5342] bg-[#F3EDE0] border border-[#E2D8C6] rounded-xl px-3 py-2">
                    <strong className="text-[#3B281B]">Note:</strong> {snapshot.budget.notes}
                  </p>
                )}
              </div>

              {/* Categories Approaching or Exceeding Limits */}
              <div className="mt-4 pt-3 border-t border-[#E6DEC9]">
                <p className="text-xs font-bold text-[#3B281B] mb-2">
                  Categories Approaching or Exceeding Limits ({snapshot.atRiskCategories.length})
                </p>
                {snapshot.atRiskCategories.length === 0 ? (
                  <p className="text-xs text-[#5A7B41] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    All budgeted categories are currently below the 75% alert threshold.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {snapshot.atRiskCategories.map((cat) => {
                      const cStyle = statusColors(cat.status);
                      return (
                        <button
                          key={cat.category}
                          type="button"
                          onClick={() => onNavigate('transactions', cat.category)}
                          className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:opacity-90 ${cStyle.badge}`}
                        >
                          <span>{cat.category}</span>
                          <span className="tabular-nums">({cat.utilizationPct}%)</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>

            {/* Threshold Alerts Panel */}
            <Card className="lg:col-span-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#D5851F]" />
                    <h3 className="text-base font-bold text-[#3B281B]">
                      Budget Threshold Alerts ({snapshot.alerts.length})
                    </h3>
                  </div>
                  <span className="text-[11px] text-[#7D6857]">75% · 90% · 100% · &gt;100%</span>
                </div>

                {snapshot.alerts.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] text-xs text-[#3F592B] flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">No budget threshold warnings active</p>
                      <p className="mt-0.5 text-[11px]">
                        Alerts trigger automatically without duplicates once spending hits 75%, 90%, 100%, or exceeds 100% of your overall or category limits.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                    {snapshot.alerts.map((al: BudgetAlertItem) => (
                      <div
                        key={al.key}
                        className={`p-3 rounded-xl border text-xs ${
                          al.severity === 'critical'
                            ? 'bg-[#F9E4DF] border-[#D99B8C] text-[#7D2B1D]'
                            : al.severity === 'warning'
                              ? 'bg-[#F6E9D2] border-[#E0C38E] text-[#6B4512]'
                              : 'bg-[#FBF3E2] border-[#E8D0A3] text-[#6B4512]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span className="flex items-center gap-1.5">
                            {al.severity === 'critical' ? (
                              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {al.title}
                          </span>
                          <span className="tabular-nums">{al.utilizationPct}%</span>
                        </div>
                        <p className="mt-1 leading-relaxed">{al.message}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <p className="mt-3 text-[11px] text-[#7D6857]">
                Each threshold alert is deduplicated per threshold &amp; period and synced to Spending Nudges when enabled.
              </p>
            </Card>
          </div>

          {/* Category-Wise Spending Progress & Comparison Visualization */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-[#3B281B]">
                    Category-Wise Spending Progress
                  </h3>
                  <p className="text-xs text-[#6B5342]">
                    Click any category to inspect its recorded transactions for {snapshot.periodLabel}.
                  </p>
                </div>
                <span className="text-xs text-[#6B5342] tabular-nums">
                  Allocated: <strong>{formatCurrency(snapshot.allocatedCategoryTotal, currency)}</strong>
                </span>
              </div>

              <div className="space-y-3">
                {snapshot.categoryProgress.map((cat) => {
                  const cStyle = statusColors(cat.status);
                  return (
                    <div
                      key={cat.category}
                      className="p-3 rounded-xl bg-[#F3EDE0]/85 border border-[#E2D8C6] hover:border-[#C9B99F] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate('transactions', cat.category)}
                          className="flex items-center gap-2 text-left cursor-pointer hover:underline"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: cat.color }}
                          />
                          <span className="text-sm font-bold text-[#3B281B]">{cat.category}</span>
                        </button>

                        <div className="flex items-center gap-2 text-xs tabular-nums">
                          <span className="font-bold text-[#3B281B]">
                            {formatCurrency(cat.spentAmount, currency)}
                          </span>
                          {cat.hasExplicitBudget ? (
                            <>
                              <span className="text-[#7D6857]">
                                / {formatCurrency(cat.limitAmount, currency)}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold ${cStyle.badge}`}
                              >
                                {cat.utilizationPct}%
                              </span>
                            </>
                          ) : (
                            <span className="text-[11px] text-[#7D6857]">No category cap</span>
                          )}
                        </div>
                      </div>

                      {cat.hasExplicitBudget ? (
                        <>
                          <div className="w-full h-2.5 rounded-full bg-[#E3DAC9] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${cStyle.bar}`}
                              style={{ width: `${Math.min(100, cat.utilizationPct)}%` }}
                            />
                          </div>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#6B5342] tabular-nums">
                            <span>
                              {cat.remainingAmount >= 0
                                ? `${formatCurrency(cat.remainingAmount, currency)} left`
                                : `Over by ${formatCurrency(Math.abs(cat.remainingAmount), currency)}`}
                            </span>
                            {cat.utilizationPct >= 75 && (
                              <span className="font-semibold text-[#8E5311]">
                                {cat.utilizationPct > 100
                                  ? 'Overspending warning'
                                  : cat.utilizationPct === 100
                                    ? 'Budget exhausted'
                                    : cat.utilizationPct >= 90
                                      ? 'High spending alert'
                                      : 'Approaching limit'}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        cat.spentAmount > 0 && (
                          <div className="mt-1 flex items-center justify-between text-[11px] text-[#6B5342]">
                            <span>Unbudgeted spending tracked under overall monthly cap</span>
                            <button
                              type="button"
                              onClick={() =>
                                openEditModal(snapshot.budget!, {
                                  category: cat.category,
                                  suggestedLimit: Math.max(500, Math.round(cat.spentAmount * 1.1)),
                                })
                              }
                              className="font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
                            >
                              + Set Limit
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>

            {/* Budget vs Actual Visualization + Gemini Budget Intelligence */}
            <div className="lg:col-span-5 space-y-5">
              {/* Custom ClearBalance Budget vs Actual Comparison Chart */}
              <Card>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h3 className="text-base font-bold text-[#3B281B]">Budget vs Actual Spend</h3>
                    <p className="text-xs text-[#6B5342]">
                      Visual comparison of budgeted cap vs recorded category spending.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-medium text-[#5A3E2B]">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#D8CCB7] inline-block" />
                      Budget
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-sm bg-[#87A96B] inline-block" />
                      Actual
                    </span>
                  </div>
                </div>

                {activeChartCategories.length === 0 ? (
                  <p className="text-xs text-[#6B5342] py-6 text-center">
                    Add category limits or record expenses to visualize category budget performance.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {activeChartCategories.slice(0, 7).map((cat) => {
                      const limitWidth = Math.round((cat.limitAmount / maxChartValue) * 100);
                      const spentWidth = Math.round((cat.spentAmount / maxChartValue) * 100);
                      const over = cat.hasExplicitBudget && cat.spentAmount > cat.limitAmount;
                      return (
                        <div key={cat.category} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#3B281B] truncate">
                              {cat.category}
                            </span>
                            <span className="text-[11px] text-[#6B5342] tabular-nums">
                              {formatCurrency(cat.spentAmount, currency)}
                              {cat.hasExplicitBudget
                                ? ` / ${formatCurrency(cat.limitAmount, currency)}`
                                : ''}
                            </span>
                          </div>
                          <div className="space-y-1">
                            {cat.hasExplicitBudget && (
                              <div className="w-full h-2 rounded-full bg-[#F3EDE0] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[#CFC3AE]"
                                  style={{ width: `${Math.max(4, limitWidth)}%` }}
                                />
                              </div>
                            )}
                            <div className="w-full h-2 rounded-full bg-[#F3EDE0] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  over ? 'bg-[#B44634]' : 'bg-[#87A96B]'
                                }`}
                                style={{
                                  width: `${cat.spentAmount > 0 ? Math.max(4, spentWidth) : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              {/* E. Gemini-Powered Budget Intelligence (Strictly Separated Advisory Output) */}
              <Card className="bg-gradient-to-br from-[#FAF6EC] via-[#F4ECDC] to-[#EBE3CE]">
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-lg bg-[#F7EAD7] text-[#D5851F] flex items-center justify-center">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <h3 className="text-base font-bold text-[#3B281B]">
                        Gemini Budget Intelligence
                      </h3>
                    </div>
                    <p className="text-xs text-[#6B5342] mt-1">
                      Advisory recommendations generated strictly from your recorded spending &amp; budget history.
                    </p>
                  </div>
                  <Button
                    variant="walnut"
                    size="sm"
                    onClick={handleGenerateAiIntelligence}
                    disabled={aiLoading}
                  >
                    {aiLoading ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Analyzing...
                      </>
                    ) : (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        {aiResult ? 'Refresh AI Advice' : 'Analyze Budget'}
                      </>
                    )}
                  </Button>
                </div>

                {aiNotice && (
                  <div className="mb-3 p-2.5 rounded-xl bg-[#F6E9D2] border border-[#E0C38E] text-[11px] text-[#6B4512]">
                    {aiNotice}
                  </div>
                )}

                {!aiResult ? (
                  <div className="p-3.5 rounded-xl bg-[#FAF6EC]/85 border border-[#DFD5C3] text-xs text-[#5A3E2B]">
                    Click <strong>Analyze Budget</strong> to receive tailored category pacing suggestions, monthly saving opportunities, and previous-month insights without altering your actual ledger figures.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#7D6857]">
                        AI-Generated Suggestions (Advisory)
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          aiResult.source === 'gemini'
                            ? 'bg-[#E4EEDB] text-[#3F592B]'
                            : 'bg-[#EDE5D6] text-[#5A3E2B]'
                        }`}
                      >
                        {aiResult.source === 'gemini' ? 'Gemini AI' : 'Deterministic Fallback'}
                      </span>
                    </div>

                    <p className="text-xs text-[#3B281B] leading-relaxed bg-[#FAF6EC] border border-[#E2D8C6] rounded-xl p-3">
                      {aiResult.summary}
                    </p>

                    {aiResult.recommendations.length > 0 && (
                      <div className="space-y-2">
                        {aiResult.recommendations.map((rec, idx) => (
                          <div
                            key={`${rec.title}-${idx}`}
                            className="p-3 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#3B281B]">{rec.title}</span>
                              {rec.estimatedMonthlySavings > 0 && (
                                <span className="text-[11px] font-bold text-[#5A7B41] tabular-nums">
                                  Save ~{formatCurrency(rec.estimatedMonthlySavings, currency)}/mo
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#6B5342] mt-1 leading-relaxed">
                              {rec.action}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {aiResult.suggestedAllocations.length > 0 && snapshot.budget && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-bold text-[#5A3E2B]">
                          Suggested Category Caps:
                        </p>
                        {aiResult.suggestedAllocations.map((alloc, idx) => (
                          <div
                            key={`${alloc.category}-${idx}`}
                            className="p-2.5 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-[#3B281B]">
                                {alloc.category}: {formatCurrency(alloc.suggestedLimit, currency)}
                              </p>
                              <p className="text-[11px] text-[#6B5342] truncate">{alloc.rationale}</p>
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openEditModal(snapshot.budget!, alloc)}
                              className="shrink-0"
                            >
                              Apply
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}

                    {aiResult.comparisonNotes.length > 0 && (
                      <ul className="space-y-1 text-[11px] text-[#5A3E2B] bg-[#F3EDE0] rounded-xl p-2.5">
                        {aiResult.comparisonNotes.map((note, idx) => (
                          <li key={idx}>• {note}</li>
                        ))}
                      </ul>
                    )}

                    <p className="text-[10.5px] text-[#7D6857] italic">{aiResult.disclaimer}</p>
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      {/* F. Budget History & Month-over-Month Performance */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#5A3E2B]" />
            <div>
              <h3 className="text-base font-bold text-[#3B281B]">
                Monthly Budget History &amp; Performance Comparison
              </h3>
              <p className="text-xs text-[#6B5342]">
                Compare budget discipline across months, unused carry-forward, overspending, and category-wise changes.
              </p>
            </div>
          </div>
          <span className="text-xs text-[#6B5342]">{history.length} budgeted month(s)</span>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-[#6B5342] py-4">
            No monthly budget history yet. Create your first monthly budget above to begin tracking historical performance.
          </p>
        ) : (
          <div className="space-y-5">
            {/* Current vs Previous Month Category-Wise Delta Comparison */}
            {currentHistoryEntry && currentHistoryEntry.previousPeriod && (
              <div className="p-4 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3]">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-[#3B281B]">
                      {currentHistoryEntry.periodLabel} vs{' '}
                      {formatPeriodLabel(currentHistoryEntry.previousPeriod)}
                    </h4>
                    <p className="text-xs text-[#6B5342]">{currentHistoryEntry.summaryText}</p>
                  </div>
                  {currentHistoryEntry.monthOverMonthDelta !== null && (
                    <div
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold tabular-nums ${
                        currentHistoryEntry.monthOverMonthDelta <= 0
                          ? 'bg-[#E4EEDB] text-[#3F592B]'
                          : 'bg-[#F9E4DF] text-[#7D2B1D]'
                      }`}
                    >
                      {currentHistoryEntry.monthOverMonthDelta <= 0 ? (
                        <ArrowDownRight className="w-3.5 h-3.5" />
                      ) : (
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {currentHistoryEntry.monthOverMonthDelta > 0 ? '+' : '-'}
                        {formatCurrency(
                          Math.abs(currentHistoryEntry.monthOverMonthDelta),
                          currency
                        )}
                        {currentHistoryEntry.monthOverMonthDeltaPct !== null
                          ? ` (${currentHistoryEntry.monthOverMonthDeltaPct > 0 ? '+' : ''}${currentHistoryEntry.monthOverMonthDeltaPct}%)`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>

                {currentHistoryEntry.categoryChanges.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {currentHistoryEntry.categoryChanges.slice(0, 6).map((ch) => (
                      <div
                        key={ch.category}
                        className="p-2.5 rounded-lg bg-[#FAF6EC] border border-[#E2D8C6] flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#3B281B] truncate">{ch.category}</p>
                          <p className="text-[11px] text-[#6B5342] tabular-nums">
                            {formatCurrency(ch.currentSpent, currency)} vs{' '}
                            {formatCurrency(ch.previousSpent, currency)}
                          </p>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            ch.delta <= 0 ? 'text-[#5A7B41]' : 'text-[#B44634]'
                          }`}
                        >
                          {ch.delta > 0 ? '+' : ch.delta < 0 ? '-' : ''}
                          {formatCurrency(Math.abs(ch.delta), currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Historical Monthly Performance Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E1D7C5] text-[#6B5342]">
                    <th className="py-2 pr-3 font-semibold">Period</th>
                    <th className="py-2 pr-3 font-semibold">Base Limit</th>
                    <th className="py-2 pr-3 font-semibold">Carry-Forward</th>
                    <th className="py-2 pr-3 font-semibold">Total Spent</th>
                    <th className="py-2 pr-3 font-semibold">Unused / Overspent</th>
                    <th className="py-2 pr-3 font-semibold">Utilization</th>
                    <th className="py-2 font-semibold">Monthly Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECE3D3]">
                  {history.map((entry) => (
                    <tr
                      key={entry.budgetId}
                      onClick={() => setSelectedPeriod(entry.period)}
                      className={`cursor-pointer transition-colors ${
                        entry.period === selectedPeriod
                          ? 'bg-[#EFE7D6]/80 font-medium'
                          : 'hover:bg-[#F5EFE3]'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-bold text-[#3B281B] whitespace-nowrap">
                        {entry.periodLabel}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                        {formatCurrency(entry.baseLimit, currency)}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap text-[#5A7B41]">
                        {entry.carryForwardAmount > 0
                          ? `+${formatCurrency(entry.carryForwardAmount, currency)}`
                          : '—'}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrency(entry.totalSpent, currency)}
                      </td>
                      <td
                        className={`py-2.5 pr-3 tabular-nums font-bold whitespace-nowrap ${
                          entry.remainingOrOverspent >= 0 ? 'text-[#5A7B41]' : 'text-[#B44634]'
                        }`}
                      >
                        {entry.remainingOrOverspent >= 0
                          ? `+${formatCurrency(entry.remainingOrOverspent, currency)} unused`
                          : `-${formatCurrency(Math.abs(entry.remainingOrOverspent), currency)} over`}
                      </td>
                      <td className="py-2.5 pr-3 tabular-nums whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            entry.status === 'overspent'
                              ? 'bg-[#F9E4DF] text-[#7D2B1D]'
                              : entry.utilizationPct >= 75
                                ? 'bg-[#F6E9D2] text-[#8E5311]'
                                : 'bg-[#E4EEDB] text-[#3F592B]'
                          }`}
                        >
                          {entry.utilizationPct}%
                        </span>
                      </td>
                      <td className="py-2.5 text-[#6B5342] min-w-[240px]">
                        {entry.summaryText}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {/* Create / Edit Monthly Budget Modal */}
      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={
          editingBudget
            ? `Edit Budget — ${formatPeriodLabel(editingBudget.period)}`
            : 'Create Monthly Budget'
        }
      >
        <form onSubmit={handleSaveBudget} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Budget Period (Month)
              </label>
              <input
                type="month"
                value={formPeriod}
                disabled={Boolean(editingBudget)}
                onChange={(e) => setFormPeriod(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#D4C7B1] text-sm text-[#3B281B] disabled:opacity-60"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Overall Monthly Spending Limit ({currency})
              </label>
              <input
                type="number"
                min="1"
                step="1"
                value={formOverallLimit}
                onChange={(e) => setFormOverallLimit(e.target.value)}
                placeholder="e.g. 45000"
                required
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#D4C7B1] text-sm text-[#3B281B]"
              />
            </div>
          </div>

          {/* Carry-forward toggle */}
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] cursor-pointer">
            <input
              type="checkbox"
              checked={formCarryForward}
              onChange={(e) => setFormCarryForward(e.target.checked)}
              className="mt-0.5 accent-[#6E8F53]"
            />
            <div className="text-xs">
              <p className="font-bold text-[#3B281B]">
                Carry forward unused budget from {formatPeriodLabel(getPreviousPeriod(formPeriod))}
              </p>
              <p className="text-[#6B5342] mt-0.5">
                {previewCarryForwardAmount > 0
                  ? `Available unused surplus from prior month: +${formatCurrency(previewCarryForwardAmount, currency)}.`
                  : 'No unused surplus from a budgeted previous month right now (adds 0 if none).'}
              </p>
            </div>
          </label>

          {/* Individual Category Limits */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <label className="text-xs font-bold text-[#3B281B]">
                Individual Category Limits (Optional)
              </label>
              <span className="text-[11px] text-[#6B5342] tabular-nums">
                Allocated total: {formatCurrency(formCategoryTotal, currency)}
              </span>
            </div>

            {Number(formOverallLimit) > 0 && formCategoryTotal > Number(formOverallLimit) && (
              <div className="mb-2 p-2.5 rounded-xl bg-[#F6E9D2] border border-[#E0C38E] text-[11px] text-[#6B4512]">
                Note: Your category limits sum to {formatCurrency(formCategoryTotal, currency)}, which exceeds your overall limit of {formatCurrency(Number(formOverallLimit), currency)}.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-60 overflow-y-auto pr-1">
              {EXPENSE_CATEGORIES.map((cat) => (
                <div
                  key={cat}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#F3EDE0]/70 border border-[#E2D8C6]"
                >
                  <span className="text-xs font-semibold text-[#3B281B] truncate">{cat}</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={formCategoryLimits[cat] ?? ''}
                    onChange={(e) =>
                      setFormCategoryLimits((prev) => ({
                        ...prev,
                        [cat]: e.target.value,
                      }))
                    }
                    placeholder="No cap"
                    aria-label={`${cat} budget limit`}
                    className="w-28 px-2.5 py-1 rounded-lg bg-[#FAF6EC] border border-[#D4C7B1] text-xs text-right text-[#3B281B] tabular-nums"
                  />
                </div>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Planning Notes (Optional)
            </label>
            <input
              type="text"
              maxLength={280}
              value={formNotes}
              onChange={(e) => setFormNotes(e.target.value)}
              placeholder="e.g. Saving extra for emergency cushion this month"
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#D4C7B1] text-sm text-[#3B281B]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : editingBudget ? 'Save Changes' : 'Create Budget'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Delete Monthly Budget"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#4A3424]">
              Are you sure you want to delete your budget for{' '}
              <strong>{formatPeriodLabel(deleteTarget.period)}</strong> (limit:{' '}
              {formatCurrency(deleteTarget.overallLimit, currency)})? Your transaction history will not be affected.
            </p>
            <div className="flex items-center justify-end gap-2.5">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleConfirmDelete}
                disabled={deleting}
              >
                {deleting ? 'Deleting...' : 'Delete Budget'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
