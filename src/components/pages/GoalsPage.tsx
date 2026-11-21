import React, { useState } from 'react';
import { Calendar, Edit3, Laptop, Plane, Plus, ShieldCheck, Target, Trash2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { addGoal, deleteGoal, updateGoalProgress } from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import { FinancialGoal } from '../../types/finance';
import { Button, Card, EmptyState, Modal } from '../ui/Primitives';

function GoalIcon({ category }: { category: string }) {
  const lower = category.toLowerCase();
  if (lower.includes('travel')) return <Plane className="w-5 h-5" />;
  if (lower.includes('tech')) return <Laptop className="w-5 h-5" />;
  if (lower.includes('safety') || lower.includes('emergency')) return <ShieldCheck className="w-5 h-5" />;
  return <Target className="w-5 h-5" />;
}

export function GoalsPage() {
  const { user, profile, goals } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [modalOpen, setModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<FinancialGoal | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Savings');
  const [targetAmount, setTargetAmount] = useState('');
  const [savedAmount, setSavedAmount] = useState('0');
  const [targetDate, setTargetDate] = useState('2027-06-01');
  const [monthlyContribution, setMonthlyContribution] = useState('5000');
  const [saving, setSaving] = useState(false);

  const openCreate = () => {
    setEditingGoal(null);
    setTitle('');
    setCategory('Savings');
    setTargetAmount('');
    setSavedAmount('0');
    setTargetDate('2027-06-01');
    setMonthlyContribution('5000');
    setModalOpen(true);
  };

  const openEdit = (g: FinancialGoal) => {
    setEditingGoal(g);
    setTitle(g.title);
    setCategory(g.category);
    setTargetAmount(String(g.targetAmount));
    setSavedAmount(String(g.savedAmount));
    setTargetDate(g.targetDate);
    setMonthlyContribution(String(g.monthlyContribution));
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim() || !Number(targetAmount)) return;
    setSaving(true);
    try {
      const target = Math.max(1, Number(targetAmount));
      const saved = Math.max(0, Number(savedAmount) || 0);
      const monthly = Math.max(0, Number(monthlyContribution) || 0);
      const nextStatus: FinancialGoal['status'] = saved >= target ? 'completed' : 'on_track';

      if (editingGoal) {
        await updateGoalProgress(user.uid, editingGoal.id, {
          title: title.trim(),
          category,
          targetAmount: target,
          savedAmount: saved,
          targetDate,
          monthlyContribution: monthly,
          status: nextStatus,
        });
      } else {
        await addGoal(user.uid, {
          title: title.trim(),
          category,
          targetAmount: target,
          savedAmount: saved,
          targetDate,
          monthlyContribution: monthly,
          status: nextStatus,
        });
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleContribute = async (g: FinancialGoal) => {
    if (!user || g.status === 'completed') return;
    const step = g.monthlyContribution > 0 ? g.monthlyContribution : Math.round(g.targetAmount * 0.1);
    const nextSaved = Math.min(g.targetAmount, g.savedAmount + step);
    await updateGoalProgress(user.uid, g.id, {
      savedAmount: nextSaved,
      status: nextSaved >= g.targetAmount ? 'completed' : 'on_track',
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#3B281B]">Your Financial Goals ({goals.length})</h2>
          <p className="text-xs sm:text-sm text-[#6B5342]">
            Plan milestones with target dates and monthly contribution estimates.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus className="w-4 h-4" />
          New Goal
        </Button>
      </div>

      {goals.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target className="w-5 h-5" />}
            title="No savings goals created yet"
            description="Add a goal such as an emergency cushion, laptop upgrade, or travel fund with a target date."
            action={
              <Button variant="primary" size="sm" onClick={openCreate}>
                Create Your First Goal
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {goals.map((goal) => {
            const pct = Math.min(100, Math.round((goal.savedAmount / Math.max(1, goal.targetAmount)) * 100));
            const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);
            const monthsNeeded =
              goal.monthlyContribution > 0 ? Math.ceil(remaining / goal.monthlyContribution) : null;

            return (
              <Card key={goal.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-xl bg-[#E7DEC9] text-[#5A3E2B] flex items-center justify-center shrink-0">
                        <GoalIcon category={goal.category} />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#3B281B]">{goal.title}</h3>
                        <p className="text-xs text-[#7D6857]">{goal.category}</p>
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-lg ${
                        goal.status === 'completed'
                          ? 'bg-[#DCE6D0] text-[#4A6833]'
                          : 'bg-[#F7EAD7] text-[#9A5B13]'
                      }`}
                    >
                      {goal.status === 'completed' ? 'Completed' : 'Active'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between mb-2">
                    <span className="text-sm font-semibold text-[#3B281B] tabular-nums">
                      {formatCurrency(goal.savedAmount, currency)} / {formatCurrency(goal.targetAmount, currency)}
                    </span>
                    <span className="text-sm font-bold text-[#5A7B41] tabular-nums">{pct}%</span>
                  </div>

                  <div className="w-full h-2.5 rounded-full bg-[#DFD5C3] overflow-hidden mb-4">
                    <div
                      className="h-full rounded-full bg-[#87A96B] transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="space-y-1 text-xs text-[#6B5342]">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5" /> Target Date
                      </span>
                      <span className="font-semibold text-[#3B281B]">{formatDisplayDate(goal.targetDate)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Monthly Pace</span>
                      <span className="font-semibold text-[#3B281B] tabular-nums">
                        {formatCurrency(goal.monthlyContribution, currency)}/mo
                        {monthsNeeded !== null && remaining > 0 ? ` (~${monthsNeeded} mos)` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-[#E2D8C6] flex items-center justify-between gap-2">
                  {goal.status !== 'completed' ? (
                    <Button variant="primary" size="sm" onClick={() => handleContribute(goal)}>
                      + Log Contribution
                    </Button>
                  ) : (
                    <span className="text-xs font-semibold text-[#5A7B41]">Goal Reached</span>
                  )}

                  <div className="flex items-center gap-1">
                    {goal.status !== 'completed' && (
                      <button
                        type="button"
                        onClick={() => openEdit(goal)}
                        aria-label={`Edit ${goal.title}`}
                        className="p-2 rounded-lg text-[#5A3E2B] hover:bg-[#E7DEC9] cursor-pointer"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => user && deleteGoal(user.uid, goal.id)}
                      aria-label={`Delete ${goal.title}`}
                      className="p-2 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingGoal ? `Edit Goal — ${editingGoal.title}` : 'Create New Financial Goal'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Goal Name</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Laptop Upgrade"
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              >
                <option value="Savings">Savings</option>
                <option value="Tech & Career">Tech & Career</option>
                <option value="Travel">Travel</option>
                <option value="Safety Net">Safety Net</option>
                <option value="Home">Home</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Target Amount</label>
              <input
                type="number"
                required
                min="1"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Saved So Far</label>
              <input
                type="number"
                required
                min="0"
                value={savedAmount}
                onChange={(e) => setSavedAmount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Target Date</label>
              <input
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Monthly Contribution</label>
              <input
                type="number"
                required
                min="0"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : editingGoal ? 'Update Goal' : 'Create Goal'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
