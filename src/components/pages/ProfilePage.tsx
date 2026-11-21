import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  History,
  Landmark,
  Scale,
  ShieldCheck,
  Sprout,
  Wallet,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { saveProfileSnapshot, updateUserProfile } from '../../lib/firestoreService';
import {
  computeFinancialModel,
  formatCurrency,
  getCurrencySymbol,
} from '../../lib/formatters';
import { AppRoute, CurrencyCode, UserProfile } from '../../types/finance';
import { Button, Card } from '../ui/Primitives';

export function ProfilePage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, profileHistory, transactions, recurringPayments, goals, debts, model } = useFinance();
  const activeCurrency = profile?.currency ?? 'INR';
  const activeDebtsCount = debts.filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0).length;

  const [displayName, setDisplayName] = useState(profile?.displayName ?? '');
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>(profile?.currency ?? 'INR');
  const [monthlyIncome, setMonthlyIncome] = useState(String(profile?.monthlyIncome ?? 0));
  const [fixedExpenses, setFixedExpenses] = useState(String(profile?.fixedExpenses ?? 0));
  const [emergencyFund, setEmergencyFund] = useState(String(profile?.emergencyFund ?? 0));
  const [liabilities, setLiabilities] = useState(String(profile?.liabilities ?? 0));
  const [liabilityCount, setLiabilityCount] = useState(
    String(profile?.liabilityCount ?? ((profile?.liabilities ?? 0) > 0 ? 1 : 0))
  );
  const [savingsTargetRate, setSavingsTargetRate] = useState(String(profile?.savingsTargetRate ?? 25));
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (!profile) return;
    setDisplayName(profile.displayName);
    setSelectedCurrency(profile.currency);
    setMonthlyIncome(String(profile.monthlyIncome));
    setFixedExpenses(String(profile.fixedExpenses));
    setEmergencyFund(String(profile.emergencyFund));
    setLiabilities(String(profile.liabilities));
    setLiabilityCount(String(profile.liabilityCount ?? (profile.liabilities > 0 ? 1 : 0)));
    setSavingsTargetRate(String(profile.savingsTargetRate));
  }, [profile]);

  const draftNumbers = useMemo(() => {
    const inc = Math.max(0, Number(monthlyIncome) || 0);
    const fix = Math.max(0, Number(fixedExpenses) || 0);
    const emg = Math.max(0, Number(emergencyFund) || 0);
    const liab = Math.max(0, Number(liabilities) || 0);
    const countRaw = Math.max(0, Math.round(Number(liabilityCount) || 0));
    const count = liab === 0 ? 0 : Math.max(1, countRaw || 1);
    const rate = Math.min(100, Math.max(0, Number(savingsTargetRate) || 0));
    return { inc, fix, emg, liab, count, rate };
  }, [monthlyIncome, fixedExpenses, emergencyFund, liabilities, liabilityCount, savingsTargetRate]);

  // Live Health Score & Net Worth preview using centralized computeFinancialModel
  const draftPreview = useMemo(() => {
    const simulatedProfile: UserProfile = {
      userId: profile?.userId ?? 'draft',
      displayName: displayName.trim() || 'Member',
      email: profile?.email ?? '',
      currency: selectedCurrency,
      monthlyIncome: draftNumbers.inc,
      fixedExpenses: draftNumbers.fix,
      emergencyFund: draftNumbers.emg,
      liabilities: draftNumbers.liab,
      liabilityCount: draftNumbers.count,
      savingsTargetRate: draftNumbers.rate,
      notificationsEnabled: profile?.notificationsEnabled ?? true,
      onboardingCompleted: true,
    };
    return computeFinancialModel(simulatedProfile, transactions, recurringPayments, goals);
  }, [profile, displayName, selectedCurrency, draftNumbers, transactions, recurringPayments, goals]);

  const symbol = getCurrencySymbol(selectedCurrency);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setValidationError(null);
    setSavedNotice(false);

    const fields = [
      { label: 'Monthly Income', val: Number(monthlyIncome) },
      { label: 'Fixed Monthly Costs', val: Number(fixedExpenses) },
      { label: 'Emergency Fund', val: Number(emergencyFund) },
      { label: 'Total Liabilities / Debt', val: Number(liabilities) },
      { label: 'Liability Accounts Count', val: Number(liabilityCount) },
    ];
    for (const f of fields) {
      if (!Number.isFinite(f.val) || f.val < 0) {
        setValidationError(`${f.label} must be a non-negative number.`);
        return;
      }
    }
    const targetRateVal = Number(savingsTargetRate);
    if (!Number.isFinite(targetRateVal) || targetRateVal < 0 || targetRateVal > 100) {
      setValidationError('Target Savings Rate must be between 0% and 100%.');
      return;
    }

    setSaving(true);
    try {
      const nextIncome = draftNumbers.inc;
      const nextFixed = draftNumbers.fix;
      const nextEmergency = draftNumbers.emg;
      const nextLiabilities = draftNumbers.liab;
      const nextLiabilityCount = draftNumbers.count;
      const nextTargetRate = draftNumbers.rate;

      await updateUserProfile(user.uid, {
        displayName: displayName.trim() || 'Member',
        currency: selectedCurrency,
        monthlyIncome: nextIncome,
        fixedExpenses: nextFixed,
        emergencyFund: nextEmergency,
        liabilities: nextLiabilities,
        liabilityCount: nextLiabilityCount,
        savingsTargetRate: nextTargetRate,
        onboardingCompleted: true,
      });

      // Compute fresh post-update snapshot synchronously so History matches new score & net worth
      const postUpdateProfile: UserProfile = {
        userId: user.uid,
        displayName: displayName.trim() || 'Member',
        email: profile?.email ?? user.email ?? '',
        currency: selectedCurrency,
        monthlyIncome: nextIncome,
        fixedExpenses: nextFixed,
        emergencyFund: nextEmergency,
        liabilities: nextLiabilities,
        liabilityCount: nextLiabilityCount,
        savingsTargetRate: nextTargetRate,
        notificationsEnabled: profile?.notificationsEnabled ?? true,
        onboardingCompleted: true,
      };
      const updatedModel = computeFinancialModel(
        postUpdateProfile,
        transactions,
        recurringPayments,
        goals
      );

      await saveProfileSnapshot(user.uid, {
        label:
          nextLiabilities !== (profile?.liabilities ?? 0)
            ? `Profile Updated (Liabilities: ${formatCurrency(nextLiabilities, selectedCurrency)})`
            : 'Profile Updated',
        monthlyIncome: updatedModel.monthlyIncome,
        monthlyExpenses: updatedModel.monthlyExpenses || nextFixed,
        savingsRate: updatedModel.savingsRate,
        healthScore: updatedModel.healthScore,
        netBalance: updatedModel.netWorth,
      });

      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const activeObligationsCount = recurringPayments.filter((r) => r.kind !== 'income').length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <Card className="lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#3B281B]">My Financial Profile</h2>
            <p className="text-xs text-[#6B5342]">
              Baseline powering Health Score, Expected Monthly Salary, Debt Ratio, and Living Twin.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => onNavigate('financial-twin')}>
            <Sprout className="w-3.5 h-3.5 text-[#6E8F53]" />
            Open Financial Twin
          </Button>
        </div>

        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Primary Currency</label>
              <select
                value={selectedCurrency}
                onChange={(e) => setSelectedCurrency(e.target.value as CurrencyCode)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Expected Monthly Salary ({symbol})
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#7D6857]">
                  {symbol}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(e.target.value)}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#7D6857] mt-1">
                Syncs expected recurring income across Dashboard & Twin without creating fake ledger entries.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Fixed Monthly Costs ({symbol})
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#7D6857]">
                  {symbol}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={fixedExpenses}
                  onChange={(e) => setFixedExpenses(e.target.value)}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Emergency Fund ({symbol})
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#7D6857]">
                  {symbol}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={emergencyFund}
                  onChange={(e) => setEmergencyFund(e.target.value)}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Target Savings Rate (%)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                required
                value={savingsTargetRate}
                onChange={(e) => setSavingsTargetRate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3.5 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3]">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Total Liabilities / Debt Amount ({symbol})
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#7D6857]">
                  {symbol}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={liabilities}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setLiabilities(nextVal);
                    if (Number(nextVal) > 0 && Number(liabilityCount) === 0) {
                      setLiabilityCount('1');
                    } else if (Number(nextVal) === 0) {
                      setLiabilityCount('0');
                    }
                  }}
                  className="w-full pl-8 pr-3.5 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
                />
              </div>
              <p className="text-[11px] text-[#7D6857] mt-1">
                Total outstanding principal ({selectedCurrency}) across loans or cards.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Number of Liability Accounts (Count)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                required
                value={liabilityCount}
                onChange={(e) => setLiabilityCount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
              />
              <p className="text-[11px] text-[#7D6857] mt-1">
                Distinct active loan or credit accounts (separate from currency amount).
              </p>
            </div>
          </div>

          {/* Debt Planner Sync Hint */}
          <div className="p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[#4A3424]">
              <Scale className="w-4 h-4 text-[#5A3E2B] shrink-0" />
              <span>
                You currently have <strong className="tabular-nums">{activeDebtsCount}</strong> active loan/card account(s) tracked in Debt Freedom Planner. Saving from Debt Planner automatically syncs your total liabilities here.
              </span>
            </div>
            <Button type="button" variant="secondary" size="sm" onClick={() => onNavigate('debt-planner')}>
              Open Debt Planner
            </Button>
          </div>

          {/* Live Health Score Preview Banner */}
          <div className="p-3.5 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-[#3B281B]">
                Live Health Score Preview: {draftPreview.healthScore}/100 ({draftPreview.healthStatus})
              </p>
              <p className="text-[11px] text-[#536841] tabular-nums">
                Savings {draftPreview.healthBreakdown.savingsPts}/25 · Runway {draftPreview.healthBreakdown.runwayPts}/20 · Debt {draftPreview.healthBreakdown.debtPts}/20 · Fixed {draftPreview.healthBreakdown.fixedCostPts}/10 · Goals {draftPreview.healthBreakdown.goalStabilityPts}/10 · Stability {draftPreview.healthBreakdown.incomeStabilityPts}/8 · Quality {draftPreview.healthBreakdown.dataQualityPts}/7
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-[#536841]">Projected Net Worth</p>
              <p className="text-sm font-bold text-[#3B281B] tabular-nums">
                {formatCurrency(draftPreview.netWorth, selectedCurrency)}
              </p>
            </div>
          </div>

          {validationError && (
            <div className="p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {savedNotice && (
            <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                Financial profile saved ({draftPreview.healthScore}/100 score synced to Dashboard, Twin & Snapshot History).
              </span>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <Button type="submit" variant="walnut" disabled={saving}>
              {saving ? 'Saving Profile...' : 'Save Financial Profile'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Right: Summary & Financial History */}
      <div className="lg:col-span-5 space-y-5">
        <Card>
          <h3 className="text-base font-bold text-[#3B281B] mb-3">Financial Commitments Summary</h3>
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between py-2 border-b border-[#E2D8C6]">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <Wallet className="w-4 h-4 text-[#6E8F53]" /> Expected Salary / Income
              </span>
              <span className="font-bold tabular-nums">{formatCurrency(model.expectedMonthlySalary, activeCurrency)}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#E2D8C6]">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <Wallet className="w-4 h-4 text-[#87A96B]" /> Recorded Bank Credits
              </span>
              <span className="font-bold tabular-nums">{formatCurrency(model.actualRecordedIncome, activeCurrency)}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#E2D8C6]">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <Scale className="w-4 h-4 text-[#B4532A]" /> Liabilities ({model.liabilityCount} acct)
              </span>
              <span className="font-bold text-[#B4532A] tabular-nums">
                {formatCurrency(model.liabilities, activeCurrency)} ({model.debtToIncomePct}% DTI)
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#E2D8C6]">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <Landmark className="w-4 h-4 text-[#D5851F]" /> Recurring Obligations
              </span>
              <span className="font-bold tabular-nums">
                {formatCurrency(model.monthlyRecurringTotal, activeCurrency)} ({activeObligationsCount})
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-[#E2D8C6]">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <ShieldCheck className="w-4 h-4 text-[#6E8F53]" /> Emergency Runway
              </span>
              <span className="font-bold tabular-nums">{model.emergencyRunwayMonths} months</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="flex items-center gap-2 text-[#6B5342]">
                <CreditCard className="w-4 h-4 text-[#5A3E2B]" /> Active Goals
              </span>
              <span className="font-bold tabular-nums">{goals.length} active</span>
            </div>
          </div>
        </Card>

        <Card>
          <div className="flex items-center gap-2 mb-3">
            <History className="w-4 h-4 text-[#5A3E2B]" />
            <h3 className="text-base font-bold text-[#3B281B]">Financial Profile History</h3>
          </div>
          {profileHistory.length === 0 ? (
            <p className="text-xs text-[#6B5342]">
              Save your financial profile to start recording timestamped snapshots of your financial trajectory.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {profileHistory.slice(0, 8).map((snap) => (
                <div
                  key={snap.id}
                  className="p-3 rounded-xl bg-[#FAF6EC] border border-[#E2D8C6] flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#3B281B]">{snap.label}</p>
                    <p className="text-[#7D6857] tabular-nums">
                      Score {snap.healthScore}/100 · Savings Rate {snap.savingsRate}%
                    </p>
                  </div>
                  <span className="font-bold text-[#5A3E2B] tabular-nums">
                    {formatCurrency(snap.netBalance, activeCurrency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
