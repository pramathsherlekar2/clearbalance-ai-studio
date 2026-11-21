import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Edit3,
  Landmark,
  Plus,
  Scale,
  Sprout,
  Trash2,
  TrendingDown,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { computeDebtPayoffComparison } from '../../lib/debtEngine';
import {
  addDebtAccount,
  deleteDebtAccount,
  recordDebtPayment,
  saveProfileSnapshot,
  updateDebtAccount,
} from '../../lib/firestoreService';
import { formatCurrency, formatShortDate, getCurrencySymbol } from '../../lib/formatters';
import { AppRoute, DebtAccount } from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

function PayoffTrajectoryChart({
  timeline,
  currency,
}: {
  timeline: Array<{
    monthIndex: number;
    label: string;
    avalancheRemaining: number;
    snowballRemaining: number;
  }>;
  currency: 'INR' | 'USD' | 'EUR' | 'GBP';
}) {
  if (timeline.length < 2) return null;

  const w = 640;
  const h = 210;
  const padL = 56;
  const padR = 20;
  const padT = 18;
  const padB = 30;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxY = Math.max(
    1000,
    ...timeline.flatMap((t) => [t.avalancheRemaining, t.snowballRemaining])
  );

  const toX = (idx: number) =>
    padL + (idx / Math.max(1, timeline.length - 1)) * plotW;
  const toY = (val: number) =>
    padT + plotH - (Math.max(0, val) / maxY) * plotH;

  const avalanchePts = timeline.map((p, i) => `${toX(i)},${toY(p.avalancheRemaining)}`).join(' ');
  const snowballPts = timeline.map((p, i) => `${toX(i)},${toY(p.snowballRemaining)}`).join(' ');

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto overflow-visible" role="img" aria-label="Debt payoff trajectory comparison">
      {[0, 0.5, 1].map((ratio) => {
        const val = maxY * (1 - ratio);
        const y = padT + plotH * ratio;
        return (
          <g key={ratio}>
            <line
              x1={padL}
              y1={y}
              x2={w - padR}
              y2={y}
              stroke="#E2D8C6"
              strokeDasharray="3 3"
            />
            <text
              x={padL - 8}
              y={y + 4}
              textAnchor="end"
              fontSize="10"
              fill="#7D6857"
            >
              {val >= 100000
                ? `${Math.round(val / 1000)}k`
                : formatCurrency(Math.round(val), currency)}
            </text>
          </g>
        );
      })}

      {/* Snowball curve */}
      <polyline
        fill="none"
        stroke="#D5851F"
        strokeWidth="2.5"
        strokeDasharray="6 4"
        points={snowballPts}
      />
      {/* Avalanche curve */}
      <polyline
        fill="none"
        stroke="#6E8F53"
        strokeWidth="3"
        points={avalanchePts}
      />

      {timeline.map((p, i) => (
        <g key={`${p.monthIndex}-${i}`}>
          <circle cx={toX(i)} cy={toY(p.avalancheRemaining)} r="3.5" fill="#6E8F53" />
          <circle cx={toX(i)} cy={toY(p.snowballRemaining)} r="3" fill="#D5851F" />
          {(i === 0 || i === timeline.length - 1 || timeline.length <= 7 || i % 2 === 0) && (
            <text
              x={toX(i)}
              y={h - 8}
              textAnchor="middle"
              fontSize="10"
              fill="#6B5342"
            >
              {p.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function DebtPlannerPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, debts, model } = useFinance();
  const currency = profile?.currency ?? 'INR';
  const symbol = getCurrencySymbol(currency);

  const [extraMonthlyPayment, setExtraMonthlyPayment] = useState(2500);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtAccount | null>(null);
  const [payDebtTarget, setPayDebtTarget] = useState<DebtAccount | null>(null);
  const [payAmount, setPayAmount] = useState('');

  // Form state
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [principal, setPrincipal] = useState('');
  const [outstandingBalance, setOutstandingBalance] = useState('');
  const [interestRateApr, setInterestRateApr] = useState('12');
  const [emiAmount, setEmiAmount] = useState('');
  const [minimumPayment, setMinimumPayment] = useState('');
  const [dueDay, setDueDay] = useState('5');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const comparison = useMemo(
    () => computeDebtPayoffComparison(debts, extraMonthlyPayment),
    [debts, extraMonthlyPayment]
  );

  const openAddModal = () => {
    setEditingDebt(null);
    setName('');
    setLender('');
    setPrincipal('');
    setOutstandingBalance('');
    setInterestRateApr('12');
    setEmiAmount('');
    setMinimumPayment('');
    setDueDay('5');
    setModalOpen(true);
  };

  const openEditModal = (debt: DebtAccount) => {
    setEditingDebt(debt);
    setName(debt.name);
    setLender(debt.lender);
    setPrincipal(String(debt.principal));
    setOutstandingBalance(String(debt.outstandingBalance));
    setInterestRateApr(String(debt.interestRateApr));
    setEmiAmount(String(debt.emiAmount));
    setMinimumPayment(String(debt.minimumPayment));
    setDueDay(String(debt.dueDay));
    setModalOpen(true);
  };

  const handleSaveDebt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setNotice(null);

    const outVal = Number(outstandingBalance);
    const aprVal = Number(interestRateApr);
    const emiVal = Number(emiAmount) || Number(minimumPayment) || 0;
    const minVal = Number(minimumPayment) || emiVal;

    if (!name.trim() || !Number.isFinite(outVal) || outVal < 0 || !Number.isFinite(aprVal) || aprVal < 0) {
      setErrorMsg('Please enter a valid debt name, non-negative balance, and interest rate (APR).');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        lender: lender.trim() || 'Lender',
        principal: Math.max(outVal, Number(principal) || outVal),
        outstandingBalance: outVal,
        interestRateApr: aprVal,
        emiAmount: emiVal,
        minimumPayment: Math.max(100, minVal),
        dueDay: Math.min(31, Math.max(1, Math.round(Number(dueDay) || 5))),
        paymentsMade: editingDebt?.paymentsMade ?? 0,
        status: outVal <= 0 ? ('paid_off' as const) : ('active' as const),
      };

      if (editingDebt) {
        await updateDebtAccount(user.uid, editingDebt.id, payload);
        setNotice(`Updated "${payload.name}" and synchronized liabilities with your Financial Profile & Health Score.`);
      } else {
        await addDebtAccount(user.uid, payload);
        setNotice(`Added "${payload.name}" and synchronized liabilities with your Financial Profile & Health Score.`);
      }
      setModalOpen(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save debt account.');
    } finally {
      setSaving(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !payDebtTarget) return;
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a payment amount greater than 0.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await recordDebtPayment(user.uid, payDebtTarget, amt);
      setNotice(
        `Recorded ${formatCurrency(amt, currency)} EMI payment toward ${payDebtTarget.name}. Liabilities & Health Score synced automatically.`
      );
      setPayDebtTarget(null);
      setPayAmount('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not log EMI payment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (debt: DebtAccount) => {
    if (!user) return;
    setErrorMsg(null);
    try {
      await deleteDebtAccount(user.uid, debt.id);
      setNotice(`Removed "${debt.name}" and updated total liabilities.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to remove debt account.');
    }
  };

  const handleSaveTwinSnapshot = async () => {
    if (!user) return;
    await saveProfileSnapshot(user.uid, {
      label: `Debt Planner Sync (${comparison.activeDebtsCount} active loans)`,
      monthlyIncome: model.monthlyIncome,
      monthlyExpenses: model.monthlyExpenses,
      savingsRate: model.savingsRate,
      healthScore: model.healthScore,
      netBalance: model.netWorth,
    });
    setNotice('Saved updated Debt & Health Score snapshot to Living Financial Twin history.');
  };

  return (
    <div className="space-y-5">
      {/* Sync Banner */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#5A3E2B]" />
              <h2 className="text-lg font-bold text-[#3B281B]">Debt Freedom Planner</h2>
            </div>
            <p className="text-xs text-[#6B5342] mt-1 leading-relaxed">
              Manage loans & credit card balances with real Avalanche vs Snowball amortization math. Every addition, edit, or EMI payment automatically updates your Financial Profile liabilities and Health Score.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={handleSaveTwinSnapshot}>
              <Sprout className="w-3.5 h-3.5 text-[#6E8F53]" />
              Sync Twin Snapshot ({model.healthScore}/100)
            </Button>
            <Button variant="walnut" size="sm" onClick={openAddModal}>
              <Plus className="w-3.5 h-3.5" />
              Add Loan / Liability
            </Button>
          </div>
        </div>

        <div className="mt-4 p-3 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] flex flex-wrap items-center justify-between gap-2 text-xs text-[#3F592B]">
          <span className="font-semibold">
            Synced with Financial Profile & Health Score: {model.healthScore}/100 ({model.healthStatus}) · Profile Liabilities: {formatCurrency(model.liabilities, currency)} ({model.liabilityCount} acct)
          </span>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="font-bold underline hover:text-[#2B3D1D] cursor-pointer"
          >
            View Financial Profile →
          </button>
        </div>

        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-3 p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </Card>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Total Active Debt"
          value={formatCurrency(comparison.totalOutstanding, currency)}
          subtitle={`${comparison.activeDebtsCount} active account(s)`}
          subtitleTone={comparison.totalOutstanding > 0 ? 'warning' : 'positive'}
          iconBg="#B4532A"
          accent="terracotta"
          icon={<Landmark className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Minimum Monthly EMIs"
          value={formatCurrency(comparison.totalMinimumMonthly, currency)}
          subtitle={`Weighted Avg APR: ${comparison.weightedAvgApr}%`}
          subtitleTone="neutral"
          iconBg="#D5851F"
          accent="amber"
          icon={<Scale className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Avalanche Debt-Free"
          value={
            comparison.activeDebtsCount > 0
              ? `${comparison.avalanche.monthsToDebtFree} mos`
              : 'Debt Free'
          }
          subtitle={
            comparison.activeDebtsCount > 0
              ? `Target: ${formatShortDate(comparison.avalanche.projectedDebtFreeDate)}`
              : 'Zero active balances'
          }
          subtitleTone="positive"
          iconBg="#87A96B"
          accent="sage"
          icon={<TrendingDown className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Interest Saved w/ Extra"
          value={formatCurrency(comparison.avalanche.interestSavedWithExtra, currency)}
          subtitle={`With +${formatCurrency(extraMonthlyPayment, currency)}/mo extra`}
          subtitleTone="positive"
          iconBg="#5A3E2B"
          accent="sage"
          icon={<Award className="w-5 h-5" />}
        />
      </div>

      {/* Strategy Comparator & Chart */}
      {comparison.activeDebtsCount > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card className="lg:col-span-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#3B281B]">Extra Monthly Payment Accelerator</h3>
              <p className="text-xs text-[#6B5342] mt-0.5">
                Simulate adding extra monthly cash above minimum EMIs.
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-[#5A3E2B]">
                <span>Extra Monthly Payment ({symbol})</span>
                <span className="text-sm font-bold text-[#3B281B] tabular-nums">
                  {formatCurrency(extraMonthlyPayment, currency)} / mo
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50000}
                step={500}
                value={Math.min(50000, extraMonthlyPayment)}
                onChange={(e) => setExtraMonthlyPayment(Number(e.target.value))}
                className="w-full accent-[#6E8F53] cursor-pointer"
              />
              <input
                type="number"
                min={0}
                step={100}
                value={extraMonthlyPayment}
                onChange={(e) => setExtraMonthlyPayment(Math.max(0, Number(e.target.value) || 0))}
                className="w-full px-3 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
              />
            </div>

            {comparison.warningNote && (
              <div className="p-3 rounded-xl bg-[#F6E9D2] border border-[#E0C38E] text-xs text-[#7D470C]">
                {comparison.warningNote}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Avalanche Card */}
              <div
                className={`p-3.5 rounded-xl border ${
                  comparison.recommendedStrategy === 'avalanche'
                    ? 'bg-[#E8EFE1] border-[#87A96B]'
                    : 'bg-[#F3EDE0] border-[#DFD5C3]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-bold text-[#3B281B]">Avalanche (High APR)</span>
                  {comparison.recommendedStrategy === 'avalanche' && (
                    <span className="px-1.5 py-0.5 rounded bg-[#6E8F53] text-[#FAF6EC] text-[10px] font-bold">
                      Best
                    </span>
                  )}
                </div>
                <p className="text-lg font-bold text-[#3B281B] tabular-nums">
                  {comparison.avalanche.monthsToDebtFree} months
                </p>
                <p className="text-[11px] text-[#5A3E2B] mt-1 tabular-nums">
                  Interest: {formatCurrency(comparison.avalanche.totalInterestPaid, currency)}
                </p>
                <p className="text-[11px] text-[#6B5342]">
                  Debt-free: {formatShortDate(comparison.avalanche.projectedDebtFreeDate)}
                </p>
              </div>

              {/* Snowball Card */}
              <div
                className={`p-3.5 rounded-xl border ${
                  comparison.recommendedStrategy === 'snowball'
                    ? 'bg-[#E8EFE1] border-[#87A96B]'
                    : 'bg-[#F3EDE0] border-[#DFD5C3]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-bold text-[#3B281B]">Snowball (Small Bal)</span>
                  {comparison.recommendedStrategy === 'snowball' && (
                    <span className="px-1.5 py-0.5 rounded bg-[#6E8F53] text-[#FAF6EC] text-[10px] font-bold">
                      Best
                    </span>
                  )}
                </div>
                <p className="text-lg font-bold text-[#3B281B] tabular-nums">
                  {comparison.snowball.monthsToDebtFree} months
                </p>
                <p className="text-[11px] text-[#5A3E2B] mt-1 tabular-nums">
                  Interest: {formatCurrency(comparison.snowball.totalInterestPaid, currency)}
                </p>
                <p className="text-[11px] text-[#6B5342]">
                  Debt-free: {formatShortDate(comparison.snowball.projectedDebtFreeDate)}
                </p>
              </div>
            </div>

            {comparison.avalancheInterestAdvantage > 0 && (
              <p className="text-xs text-[#536841] font-medium">
                Avalanche saves {formatCurrency(comparison.avalancheInterestAdvantage, currency)} more in total interest compared to Snowball.
              </p>
            )}
          </Card>

          <Card className="lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-base font-bold text-[#3B281B]">Balance Payoff Trajectory</h3>
                <p className="text-xs text-[#6B5342]">Remaining principal curve until debt freedom</p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#3F592B] font-semibold">
                  <span className="w-3 h-1 bg-[#6E8F53] rounded" /> Avalanche
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#8E5311] font-semibold">
                  <span className="w-3 h-1 bg-[#D5851F] rounded" /> Snowball
                </span>
              </div>
            </div>
            <PayoffTrajectoryChart timeline={comparison.timeline} currency={currency} />
          </Card>
        </div>
      ) : null}

      {/* Debt Accounts List */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-[#3B281B]">Active & Paid Debt Accounts</h3>
          <span className="text-xs text-[#6B5342]">{debts.length} account(s) recorded</span>
        </div>

        {debts.length === 0 ? (
          <EmptyState
            icon={<Scale className="w-6 h-6" />}
            title="No loans or debt accounts added yet"
            description="Add an education loan, credit card balance, car loan, or personal loan to compare Avalanche vs Snowball strategies and log EMI payments."
            action={
              <Button variant="walnut" size="sm" onClick={openAddModal}>
                <Plus className="w-3.5 h-3.5" />
                Add First Debt Account
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {debts.map((debt) => {
              const paidPct =
                debt.principal > 0
                  ? Math.min(100, Math.round(((debt.principal - debt.outstandingBalance) / debt.principal) * 100))
                  : 0;
              const isPaidOff = debt.status === 'paid_off' || debt.outstandingBalance <= 0;
              return (
                <div
                  key={debt.id}
                  className="p-4 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#3B281B]">{debt.name}</h4>
                        <p className="text-xs text-[#6B5342]">
                          {debt.lender} · {debt.interestRateApr}% APR · Due day {debt.dueDay}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                          isPaidOff
                            ? 'bg-[#E4EEDB] text-[#3F592B]'
                            : 'bg-[#F6E9D2] text-[#8E5311]'
                        }`}
                      >
                        {isPaidOff ? 'Paid Off' : 'Active'}
                      </span>
                    </div>

                    <div className="mt-3 flex items-baseline justify-between">
                      <div>
                        <p className="text-[11px] text-[#7D6857]">Outstanding</p>
                        <p className="text-lg font-bold text-[#B44634] tabular-nums">
                          {formatCurrency(debt.outstandingBalance, currency)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] text-[#7D6857]">Monthly EMI / Min</p>
                        <p className="text-sm font-bold text-[#3B281B] tabular-nums">
                          {formatCurrency(debt.emiAmount || debt.minimumPayment, currency)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-2.5">
                      <div className="flex justify-between text-[11px] text-[#6B5342] mb-1">
                        <span>Principal Repaid: {paidPct}%</span>
                        <span>{debt.paymentsMade} payment(s) logged</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#E1D7C5] overflow-hidden">
                        <div
                          className="h-full bg-[#87A96B] rounded-full transition-all"
                          style={{ width: `${paidPct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E1D7C5]">
                    {!isPaidOff && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setPayDebtTarget(debt);
                          setPayAmount(String(debt.emiAmount || debt.minimumPayment || 1000));
                        }}
                      >
                        Log EMI Payment
                      </Button>
                    )}
                    <div className="flex items-center gap-1 ml-auto">
                      <Button variant="ghost" size="sm" onClick={() => openEditModal(debt)}>
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDelete(debt)}
                        className="text-[#9E3828] hover:bg-[#F9E4DF]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Add/Edit Debt Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingDebt ? `Edit ${editingDebt.name}` : 'Add Loan / Debt Account'}
      >
        <form onSubmit={handleSaveDebt} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Loan / Card Name</label>
              <input
                type="text"
                required
                placeholder="e.g., Car Loan, HDFC Credit Card"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Lender / Bank</label>
              <input
                type="text"
                placeholder="e.g., HDFC Bank"
                value={lender}
                onChange={(e) => setLender(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Outstanding Balance ({symbol})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={outstandingBalance}
                onChange={(e) => setOutstandingBalance(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Original Principal ({symbol})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                placeholder="Defaults to balance"
                value={principal}
                onChange={(e) => setPrincipal(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Interest APR (%)</label>
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                required
                value={interestRateApr}
                onChange={(e) => setInterestRateApr(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">EMI Amount ({symbol})</label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={emiAmount}
                onChange={(e) => setEmiAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Due Day (1–31)</label>
              <input
                type="number"
                min="1"
                max="31"
                required
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Minimum Monthly Payment ({symbol})
            </label>
            <input
              type="number"
              min="0"
              step="any"
              placeholder="Defaults to EMI amount"
              value={minimumPayment}
              onChange={(e) => setMinimumPayment(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="walnut" disabled={saving}>
              {saving ? 'Saving...' : editingDebt ? 'Save Changes' : 'Add Debt Account'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Log EMI Payment Modal */}
      <Modal
        open={Boolean(payDebtTarget)}
        onClose={() => setPayDebtTarget(null)}
        title={payDebtTarget ? `Log Payment — ${payDebtTarget.name}` : 'Log Payment'}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          {payDebtTarget && (
            <p className="text-xs text-[#6B5342]">
              Current outstanding balance:{' '}
              <strong className="text-[#3B281B]">
                {formatCurrency(payDebtTarget.outstandingBalance, currency)}
              </strong>
              . Logging a payment reduces principal and immediately updates your Financial Health Score.
            </p>
          )}
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Payment Amount ({symbol})
            </label>
            <input
              type="number"
              min="1"
              step="any"
              required
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPayDebtTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Recording...' : 'Confirm Payment'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
