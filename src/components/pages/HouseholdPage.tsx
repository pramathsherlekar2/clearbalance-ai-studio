import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Plus,
  Receipt,
  Target,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  addHouseholdExpense,
  addHouseholdGoal,
  contributeHouseholdGoal,
  createHousehold,
  createHouseholdInvite,
  deleteHouseholdExpense,
  redeemHouseholdInvite,
  removeHouseholdMember,
  syncHouseholdMemberAccess,
  toggleHouseholdBillSettled,
  updateHouseholdBudget,
} from '../../lib/firestoreService';
import { formatCurrency, formatShortDate, getCurrencySymbol } from '../../lib/formatters';
import { CurrencyCode, HouseholdGoal } from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

export function HouseholdPage() {
  const {
    user,
    profile,
    households,
    activeHouseholdId,
    setActiveHouseholdId,
    householdMembers,
    householdExpenses,
    householdGoals,
  } = useFinance();

  const activeHousehold = useMemo(
    () => households.find((h) => h.id === activeHouseholdId) ?? households[0] ?? null,
    [households, activeHouseholdId]
  );

  const isAdmin = Boolean(
    user && activeHousehold && activeHousehold.adminIds.includes(user.uid)
  );
  const hhCurrency = activeHousehold?.currency ?? profile?.currency ?? 'INR';
  const symbol = getCurrencySymbol(hhCurrency);

  // Sync memberIds onto existing subcollection documents whenever an admin views a household whose roster grew
  useEffect(() => {
    if (!isAdmin || !activeHousehold) return;
    syncHouseholdMemberAccess(
      activeHousehold,
      householdMembers,
      householdExpenses,
      householdGoals
    ).catch((err) => {
      console.error('Household access sync skipped:', err);
    });
  }, [isAdmin, activeHousehold, householdMembers, householdExpenses, householdGoals]);

  // Create / Join state
  const [newName, setNewName] = useState('');
  const [newBudget, setNewBudget] = useState('40000');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>(profile?.currency ?? 'INR');
  const [inviteInput, setInviteInput] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState<string | null>(null);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState('');

  // Add Expense Modal
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState('Groceries & Shared');
  const [expAmount, setExpAmount] = useState('');
  const [expPaidByUid, setExpPaidByUid] = useState('');
  const [expSplitMode, setExpSplitMode] = useState<'equal' | 'custom'>('equal');
  const [customShares, setCustomShares] = useState<Record<string, string>>({});
  const [expIsSharedBill, setExpIsSharedBill] = useState(false);
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));

  // Add Goal / Contribute Modal
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');
  const [goalSaved, setGoalSaved] = useState('0');
  const [goalDate, setGoalDate] = useState('2027-06-01');
  const [contributeGoalTarget, setContributeGoalTarget] = useState<HouseholdGoal | null>(null);
  const [contributeAmount, setContributeAmount] = useState('');

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Compute Household Totals & Net Member Settlements
  const metrics = useMemo(() => {
    const totalSpent = householdExpenses.reduce((s, e) => s + e.amount, 0);
    const pendingBills = householdExpenses.filter((e) => e.isSharedBill && e.billStatus === 'pending');
    const budget = activeHousehold?.monthlyBudget ?? 0;
    const budgetRemaining = budget > 0 ? budget - totalSpent : 0;

    // Net balance per member: + means owed money, - means owes money (for pending / active split expenses)
    const netByUid = new Map<string, number>();
    for (const m of householdMembers) netByUid.set(m.userId, 0);

    for (const exp of householdExpenses) {
      if (exp.isSharedBill && exp.billStatus === 'settled') continue;
      netByUid.set(exp.paidByUid, (netByUid.get(exp.paidByUid) ?? 0) + exp.amount);
      for (const [uid, share] of Object.entries(exp.shares ?? {})) {
        netByUid.set(uid, (netByUid.get(uid) ?? 0) - Number(share || 0));
      }
    }

    const balances = householdMembers.map((m) => ({
      uid: m.userId,
      name: m.displayName,
      net: Math.round((netByUid.get(m.userId) ?? 0) * 100) / 100,
    }));

    return { totalSpent, pendingBillsCount: pendingBills.length, budget, budgetRemaining, balances };
  }, [householdExpenses, householdMembers, activeHousehold]);

  const handleCreateHousehold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !newName.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const id = await createHousehold(
        user.uid,
        profile?.displayName || user.displayName || 'Admin',
        newName.trim(),
        newCurrency,
        Number(newBudget) || 0
      );
      setActiveHouseholdId(id);
      setNewName('');
      setNotice('Household workspace created! Share a single-use invite code whenever you want to add a member.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create household.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !inviteInput.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const joinedId = await redeemHouseholdInvite(
        inviteInput.trim(),
        user.uid,
        profile?.displayName || user.displayName || 'Member'
      );
      setActiveHouseholdId(joinedId);
      setInviteInput('');
      setNotice('Joined household workspace via invite code.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not redeem invite code.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateInvite = async () => {
    if (!user || !activeHousehold) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const code = await createHouseholdInvite(activeHousehold, user.uid);
      setGeneratedInvite(code);
      setNotice(`Generated single-use invite code: ${code}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create invite code.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenExpenseModal = () => {
    const defaultPayer = user?.uid || householdMembers[0]?.userId || '';
    setExpPaidByUid(defaultPayer);
    setExpTitle('');
    setExpAmount('');
    setExpSplitMode('equal');
    setExpIsSharedBill(false);
    setExpDate(new Date().toISOString().slice(0, 10));
    const initShares: Record<string, string> = {};
    for (const m of householdMembers) initShares[m.userId] = '';
    setCustomShares(initShares);
    setExpenseModalOpen(true);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeHousehold) return;
    const total = Math.max(0, Number(expAmount) || 0);
    if (!expTitle.trim() || total <= 0) {
      setErrorMsg('Enter an expense description and amount greater than 0.');
      return;
    }

    const roster = householdMembers.length > 0 ? householdMembers : [{ userId: user.uid, displayName: profile?.displayName || 'Me' }];
    const shares: Record<string, number> = {};

    if (expSplitMode === 'equal') {
      const perPerson = Number((total / roster.length).toFixed(2));
      roster.forEach((m, idx) => {
        if (idx === roster.length - 1) {
          const allocatedSoFar = Object.values(shares).reduce((s, v) => s + v, 0);
          shares[m.userId] = Number((total - allocatedSoFar).toFixed(2));
        } else {
          shares[m.userId] = perPerson;
        }
      });
    } else {
      let sumCustom = 0;
      for (const m of roster) {
        const val = Math.max(0, Number(customShares[m.userId]) || 0);
        shares[m.userId] = val;
        sumCustom += val;
      }
      if (Math.abs(sumCustom - total) > 1) {
        setErrorMsg(`Custom split shares (${formatCurrency(sumCustom, hhCurrency)}) must equal total amount (${formatCurrency(total, hhCurrency)}).`);
        return;
      }
    }

    const payer = roster.find((m) => m.userId === expPaidByUid) ?? roster[0];
    setBusy(true);
    setErrorMsg(null);
    try {
      await addHouseholdExpense(activeHousehold, {
        title: expTitle.trim(),
        category: expCategory,
        amount: total,
        paidByUid: payer.userId,
        paidByName: payer.displayName,
        splitMode: expSplitMode,
        shares,
        date: expDate,
        notes: '',
        isSharedBill: expIsSharedBill,
        billStatus: 'pending',
        createdBy: user.uid,
      });
      setExpenseModalOpen(false);
      setNotice(`Added shared expense "${expTitle.trim()}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save household expense.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeHousehold || !goalTitle.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await addHouseholdGoal(activeHousehold, {
        title: goalTitle.trim(),
        targetAmount: Math.max(1, Number(goalTarget) || 1000),
        savedAmount: Math.max(0, Number(goalSaved) || 0),
        targetDate: goalDate,
        lastContributorName: profile?.displayName || 'Member',
        createdBy: user.uid,
        status: 'active',
      });
      setGoalModalOpen(false);
      setGoalTitle('');
      setGoalTarget('');
      setNotice('Added shared household savings goal.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create shared goal.');
    } finally {
      setBusy(false);
    }
  };

  const handleContributeGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHousehold || !contributeGoalTarget) return;
    const amt = Number(contributeAmount);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setBusy(true);
    try {
      await contributeHouseholdGoal(
        activeHousehold.id,
        contributeGoalTarget,
        amt,
        profile?.displayName || user?.displayName || 'Member'
      );
      setContributeGoalTarget(null);
      setContributeAmount('');
      setNotice(`Added ${formatCurrency(amt, hhCurrency)} to "${contributeGoalTarget.title}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBudget = async () => {
    if (!activeHousehold) return;
    await updateHouseholdBudget(activeHousehold.id, Math.max(0, Number(budgetDraft) || 0));
    setEditingBudget(false);
    setNotice('Updated shared household monthly budget.');
  };

  return (
    <div className="space-y-5">
      {/* Privacy Isolation Notice */}
      <Card>
        <div className="p-3.5 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] flex items-start gap-3 text-xs text-[#3F592B]">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#536841]" />
          <div>
            <p className="font-bold">Strict Privacy & Consent Isolation</p>
            <p className="mt-0.5 leading-relaxed">
              Only shared household budgets, split expenses, bills, and joint goals live inside this workspace. Household members can never access your private bank statements, personal ledger, debt accounts, or individual net worth.
            </p>
          </div>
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

      {!activeHousehold ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Card>
            <div className="flex items-center gap-2 mb-3">
              <Users className="w-5 h-5 text-[#6E8F53]" />
              <h3 className="text-base font-bold text-[#3B281B]">Create Shared Household</h3>
            </div>
            <form onSubmit={handleCreateHousehold} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Household Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g., Home Budget, Apartment 4B"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#F3EDE0] border border-[#CFC3AE] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Monthly Shared Budget</label>
                  <input
                    type="number"
                    min="0"
                    value={newBudget}
                    onChange={(e) => setNewBudget(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F3EDE0] border border-[#CFC3AE] text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Currency</label>
                  <select
                    value={newCurrency}
                    onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)}
                    className="w-full px-3 py-2 rounded-xl bg-[#F3EDE0] border border-[#CFC3AE] text-sm"
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </div>
              </div>
              <Button type="submit" variant="walnut" disabled={busy}>
                <Plus className="w-4 h-4" />
                Create Workspace
              </Button>
            </form>
          </Card>

          <Card>
            <div className="flex items-center gap-2 mb-3">
              <KeyRound className="w-5 h-5 text-[#D5851F]" />
              <h3 className="text-base font-bold text-[#3B281B]">Join Household via Invite Code</h3>
            </div>
            <p className="text-xs text-[#6B5342] mb-4">
              Paste a single-use invite code shared by a household admin (e.g. CBH-7F3A9C).
            </p>
            <form onSubmit={handleJoinInvite} className="space-y-3.5">
              <input
                type="text"
                required
                placeholder="CBH-XXXXXX"
                value={inviteInput}
                onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 rounded-xl bg-[#F3EDE0] border border-[#CFC3AE] text-sm font-mono uppercase tracking-wider"
              />
              <Button type="submit" variant="primary" disabled={busy}>
                <UserPlus className="w-4 h-4" />
                Join Household
              </Button>
            </form>
          </Card>
        </div>
      ) : (
        <>
          {/* Workspace Header */}
          <Card>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-[#5A3E2B] text-[#FAF6EC] flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-bold text-[#3B281B]">{activeHousehold.name}</h2>
                    {households.length > 1 && (
                      <select
                        value={activeHousehold.id}
                        onChange={(e) => setActiveHouseholdId(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[#EDE5D6] border border-[#D4C7B1] text-xs font-semibold text-[#3B281B]"
                      >
                        {households.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <p className="text-xs text-[#6B5342]">
                    {householdMembers.length} member(s) · Currency: {hhCurrency} · Role:{' '}
                    {isAdmin ? 'Admin' : 'Member'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <Button variant="secondary" size="sm" onClick={handleGenerateInvite} disabled={busy}>
                    <UserPlus className="w-3.5 h-3.5" />
                    Invite Member
                  </Button>
                )}
                <Button variant="secondary" size="sm" onClick={() => setGoalModalOpen(true)}>
                  <Target className="w-3.5 h-3.5 text-[#6E8F53]" />
                  Add Joint Goal
                </Button>
                <Button variant="walnut" size="sm" onClick={handleOpenExpenseModal}>
                  <Plus className="w-3.5 h-3.5" />
                  Add Shared Expense
                </Button>
              </div>
            </div>

            {generatedInvite && (
              <div className="mt-4 p-3 rounded-xl bg-[#F3EDE0] border border-[#D5851F]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  Single-use invite code: <strong className="font-mono text-sm text-[#3B281B]">{generatedInvite}</strong>
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(generatedInvite);
                    setNotice('Invite code copied to clipboard.');
                  }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Code
                </Button>
              </div>
            )}
          </Card>

          {/* Summary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryStatCard
              title="Shared Monthly Budget"
              value={formatCurrency(metrics.budget, hhCurrency)}
              subtitle={
                metrics.budget > 0
                  ? `${formatCurrency(Math.max(0, metrics.budgetRemaining), hhCurrency)} remaining`
                  : 'No budget cap set'
              }
              subtitleTone={metrics.budgetRemaining >= 0 ? 'positive' : 'warning'}
              iconBg="#87A96B"
              accent="sage"
              icon={<Users className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Shared Expenses Logged"
              value={formatCurrency(metrics.totalSpent, hhCurrency)}
              subtitle={`${householdExpenses.length} shared entry(s)`}
              subtitleTone="neutral"
              iconBg="#5A3E2B"
              accent="sage"
              icon={<Receipt className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Pending Shared Bills"
              value={String(metrics.pendingBillsCount)}
              subtitle={metrics.pendingBillsCount > 0 ? 'Awaiting settlement' : 'All bills settled'}
              subtitleTone={metrics.pendingBillsCount > 0 ? 'warning' : 'positive'}
              iconBg="#D5851F"
              accent="amber"
              icon={<Receipt className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Joint Savings Goals"
              value={String(householdGoals.length)}
              subtitle="Tracked collaboratively"
              subtitleTone="positive"
              iconBg="#6E8F53"
              accent="sage"
              icon={<Target className="w-5 h-5" />}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Shared Expenses & Net Settlement */}
            <Card className="lg:col-span-7 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-[#3B281B]">Shared Expenses & Split Bills</h3>
                <span className="text-xs text-[#6B5342]">{householdExpenses.length} entries</span>
              </div>

              {householdExpenses.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="w-6 h-6" />}
                  title="No shared expenses logged yet"
                  description="Add groceries, rent, utilities, or shared bills with equal or custom member splits."
                  action={
                    <Button variant="walnut" size="sm" onClick={handleOpenExpenseModal}>
                      Add Shared Expense
                    </Button>
                  }
                />
              ) : (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {householdExpenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#3B281B]">{exp.title}</span>
                          <span className="px-2 py-0.5 rounded bg-[#E7DEC9] text-[#5A3E2B] text-[10px] font-semibold">
                            {exp.splitMode === 'equal' ? 'Equal split' : 'Custom split'}
                          </span>
                          {exp.isSharedBill && (
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                exp.billStatus === 'settled'
                                  ? 'bg-[#E4EEDB] text-[#3F592B]'
                                  : 'bg-[#F6E9D2] text-[#8E5311]'
                              }`}
                            >
                              Bill: {exp.billStatus}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6B5342] mt-0.5">
                          Paid by <strong>{exp.paidByName}</strong> · {formatShortDate(exp.date)} · {exp.category}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm font-bold text-[#3B281B] tabular-nums mr-1">
                          {formatCurrency(exp.amount, hhCurrency)}
                        </span>
                        {exp.isSharedBill && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              toggleHouseholdBillSettled(
                                activeHousehold.id,
                                exp.id,
                                exp.billStatus === 'settled' ? 'pending' : 'settled'
                              )
                            }
                          >
                            {exp.billStatus === 'settled' ? 'Reopen' : 'Mark Settled'}
                          </Button>
                        )}
                        {(isAdmin || exp.createdBy === user?.uid) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => deleteHouseholdExpense(activeHousehold.id, exp.id)}
                            className="text-[#9E3828] hover:bg-[#F9E4DF]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Right Column: Member Net Balances, Directory & Joint Goals */}
            <div className="lg:col-span-5 space-y-5">
              {/* Net Balances & Roster */}
              <Card>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-bold text-[#3B281B]">Members & Net Split Balances</h3>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setBudgetDraft(String(activeHousehold.monthlyBudget));
                        setEditingBudget((v) => !v);
                      }}
                      className="text-xs font-semibold text-[#5A3E2B] underline cursor-pointer"
                    >
                      Edit Budget
                    </button>
                  )}
                </div>

                {editingBudget && isAdmin && (
                  <div className="mb-3 p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      value={budgetDraft}
                      onChange={(e) => setBudgetDraft(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-xs tabular-nums"
                    />
                    <Button variant="primary" size="sm" onClick={handleSaveBudget}>
                      Save
                    </Button>
                  </div>
                )}

                <div className="space-y-2">
                  {metrics.balances.map((b) => {
                    const memberObj = householdMembers.find((m) => m.userId === b.uid);
                    const canRemove = isAdmin && b.uid !== activeHousehold.ownerId;
                    return (
                      <div
                        key={b.uid}
                        className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-[#3B281B]">
                            {b.name}{' '}
                            {b.uid === user?.uid && (
                              <span className="text-[10px] font-normal text-[#6B5342]">(You)</span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#7D6857] capitalize">
                            {memberObj?.role ?? 'member'}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-bold tabular-nums ${
                              b.net > 0
                                ? 'text-[#536841]'
                                : b.net < 0
                                  ? 'text-[#B44634]'
                                  : 'text-[#6B5342]'
                            }`}
                          >
                            {b.net > 0
                              ? `Owed +${formatCurrency(b.net, hhCurrency)}`
                              : b.net < 0
                                ? `Owes ${formatCurrency(Math.abs(b.net), hhCurrency)}`
                                : 'Settled'}
                          </span>
                          {canRemove && (
                            <button
                              type="button"
                              title="Remove member"
                              onClick={() => removeHouseholdMember(activeHousehold, b.uid)}
                              className="p-1 rounded text-[#9E3828] hover:bg-[#F9E4DF] cursor-pointer"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Joint Goals */}
              <Card>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-bold text-[#3B281B]">Shared Savings Goals</h3>
                  <Button variant="ghost" size="sm" onClick={() => setGoalModalOpen(true)}>
                    + New Goal
                  </Button>
                </div>

                {householdGoals.length === 0 ? (
                  <p className="text-xs text-[#6B5342]">
                    No shared household goals yet. Create one for joint rent deposits, home appliances, or family travel.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {householdGoals.map((g) => {
                      const pct = Math.min(
                        100,
                        Math.round((g.savedAmount / Math.max(1, g.targetAmount)) * 100)
                      );
                      return (
                        <div
                          key={g.id}
                          className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-[#3B281B]">{g.title}</span>
                            <span className="text-xs font-bold text-[#536841] tabular-nums">{pct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-[#E1D7C5] overflow-hidden">
                            <div
                              className="h-full bg-[#87A96B] rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-[#6B5342]">
                            <span className="tabular-nums">
                              {formatCurrency(g.savedAmount, hhCurrency)} /{' '}
                              {formatCurrency(g.targetAmount, hhCurrency)}
                            </span>
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setContributeGoalTarget(g);
                                setContributeAmount('2000');
                              }}
                            >
                              Contribute
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      {/* Add Shared Expense Modal */}
      <Modal
        open={expenseModalOpen}
        onClose={() => setExpenseModalOpen(false)}
        title="Add Shared Household Expense"
      >
        <form onSubmit={handleAddExpense} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Title</label>
            <input
              type="text"
              required
              placeholder="e.g., Weekly Groceries, Fiber Internet Bill"
              value={expTitle}
              onChange={(e) => setExpTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Total Amount ({symbol})
              </label>
              <input
                type="number"
                min="1"
                step="any"
                required
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Date</label>
              <input
                type="date"
                required
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Paid By</label>
              <select
                value={expPaidByUid}
                onChange={(e) => setExpPaidByUid(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              >
                {householdMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Split Mode</label>
              <select
                value={expSplitMode}
                onChange={(e) => setExpSplitMode(e.target.value as 'equal' | 'custom')}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              >
                <option value="equal">Equal Split</option>
                <option value="custom">Custom Shares</option>
              </select>
            </div>
          </div>

          {expSplitMode === 'custom' && (
            <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] space-y-2">
              <p className="text-xs font-semibold text-[#5A3E2B]">
                Custom Share per Member (must equal {symbol}{expAmount || 0})
              </p>
              {householdMembers.map((m) => (
                <div key={m.userId} className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#3B281B]">{m.displayName}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={customShares[m.userId] ?? ''}
                    onChange={(e) =>
                      setCustomShares((prev) => ({ ...prev, [m.userId]: e.target.value }))
                    }
                    className="w-28 px-2.5 py-1 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-xs tabular-nums"
                  />
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Category</label>
            <input
              type="text"
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#3B281B] cursor-pointer">
            <input
              type="checkbox"
              checked={expIsSharedBill}
              onChange={(e) => setExpIsSharedBill(e.target.checked)}
              className="accent-[#6E8F53]"
            />
            <span>Track as a Shared Recurring / Utility Bill with Pending/Settled status</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setExpenseModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="walnut" disabled={busy}>
              {busy ? 'Saving...' : 'Save Shared Expense'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Joint Goal Modal */}
      <Modal
        open={goalModalOpen}
        onClose={() => setGoalModalOpen(false)}
        title="Add Joint Household Goal"
      >
        <form onSubmit={handleAddGoal} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Goal Title</label>
            <input
              type="text"
              required
              placeholder="e.g., Joint Emergency Buffer, Family Vacation"
              value={goalTitle}
              onChange={(e) => setGoalTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Target ({symbol})</label>
              <input
                type="number"
                min="1"
                required
                value={goalTarget}
                onChange={(e) => setGoalTarget(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Already Saved</label>
              <input
                type="number"
                min="0"
                value={goalSaved}
                onChange={(e) => setGoalSaved(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Target Date</label>
            <input
              type="date"
              required
              value={goalDate}
              onChange={(e) => setGoalDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setGoalModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="walnut" disabled={busy}>
              {busy ? 'Saving...' : 'Create Joint Goal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Contribute to Goal Modal */}
      <Modal
        open={Boolean(contributeGoalTarget)}
        onClose={() => setContributeGoalTarget(null)}
        title={contributeGoalTarget ? `Contribute — ${contributeGoalTarget.title}` : 'Contribute'}
      >
        <form onSubmit={handleContributeGoal} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Contribution Amount ({symbol})
            </label>
            <input
              type="number"
              min="1"
              step="any"
              required
              value={contributeAmount}
              onChange={(e) => setContributeAmount(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setContributeGoalTarget(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? 'Adding...' : 'Add Contribution'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
