import React, { useState } from 'react';
import { AlertTriangle, BellRing, Plus, Tv, TrendingUp } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  addRecurringPayment,
  updateRecurringStatus,
} from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

export function SubscriptionsPage() {
  const { user, profile, recurringPayments, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const subscriptions = recurringPayments.filter((r) => r.kind === 'subscription');
  const priceHikeCount = subscriptions.filter((s) => s.priceIncreased).length;
  const unusedCount = subscriptions.filter((s) => s.potentiallyUnused).length;

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<'Monthly' | 'Quarterly' | 'Yearly'>('Monthly');
  const [nextDate, setNextDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  const handleAddSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim() || !Number(amount)) return;
    setSaving(true);
    try {
      await addRecurringPayment(user.uid, {
        name: name.trim(),
        kind: 'subscription',
        amount: Math.max(1, Number(amount)),
        previousAmount: Math.max(1, Number(amount)),
        frequency,
        nextDate,
        status: 'Active',
        lastUsedDate: new Date().toISOString().slice(0, 10),
        priceIncreased: false,
        potentiallyUnused: false,
      });
      setName('');
      setAmount('');
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SummaryStatCard
          title="Monthly Subscription Spend"
          value={formatCurrency(model.monthlySubscriptionTotal, currency)}
          subtitle={`${formatCurrency(model.monthlySubscriptionTotal * 12, currency)} / year annualized`}
          iconBg="#87A96B"
          icon={<Tv className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Price Increase Warnings"
          value={String(priceHikeCount)}
          subtitle={priceHikeCount > 0 ? 'Review increased renewal rates' : 'No unexpected hikes'}
          subtitleTone={priceHikeCount > 0 ? 'warning' : 'positive'}
          iconBg="#D5851F"
          icon={<TrendingUp className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Potentially Unused"
          value={String(unusedCount)}
          subtitle={unusedCount > 0 ? 'No recent activity detected' : 'All subscriptions active'}
          subtitleTone={unusedCount > 0 ? 'warning' : 'positive'}
          iconBg="#5A3E2B"
          icon={<BellRing className="w-5 h-5" />}
        />
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#3B281B]">Your Subscriptions</h2>
        <Button variant="walnut" size="sm" onClick={() => setModalOpen(true)}>
          <Plus className="w-4 h-4" />
          Add Subscription
        </Button>
      </div>

      {subscriptions.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Tv className="w-5 h-5" />}
            title="No subscriptions monitored yet"
            description="Add streaming, software, or membership subscriptions to monitor renewals, price hikes, and unused spend."
            action={
              <Button variant="primary" size="sm" onClick={() => setModalOpen(true)}>
                Add Subscription
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {subscriptions.map((sub) => {
            const pctHike =
              sub.previousAmount > 0 && sub.amount > sub.previousAmount
                ? Math.round(((sub.amount - sub.previousAmount) / sub.previousAmount) * 100)
                : 0;
            return (
              <Card key={sub.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-[#5A3E2B] text-[#FAF6EC] font-bold text-sm flex items-center justify-center shrink-0">
                        {sub.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-[#3B281B]">{sub.name}</h3>
                        <p className="text-xs text-[#6B5342]">
                          Renews {formatDisplayDate(sub.nextDate)} · {sub.frequency}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        user &&
                        updateRecurringStatus(
                          user.uid,
                          sub.id,
                          sub.status === 'Active' ? 'Paused' : 'Active'
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                        sub.status === 'Active'
                          ? 'bg-[#DCE6D0] text-[#4A6833]'
                          : 'bg-[#E2D8C6] text-[#6B5342]'
                      }`}
                    >
                      {sub.status}
                    </button>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="text-2xl font-bold text-[#3B281B] tabular-nums">
                      {formatCurrency(sub.amount, currency)}
                    </span>
                    <span className="text-xs text-[#7D6857]">/{sub.frequency.toLowerCase()}</span>
                  </div>

                  {(sub.priceIncreased || sub.potentiallyUnused) && (
                    <div className="mt-3 space-y-1.5">
                      {sub.priceIncreased && (
                        <div className="p-2 rounded-lg bg-[#F9E4DF] text-xs font-medium text-[#8B3221] flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                          <span>Price increased {pctHike > 0 ? `+${pctHike}%` : 'recently'}</span>
                        </div>
                      )}
                      {sub.potentiallyUnused && (
                        <div className="p-2 rounded-lg bg-[#F7EAD7] text-xs font-medium text-[#8C5214] flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Potentially unused: no activity in 60+ days</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add Subscription">
        <form onSubmit={handleAddSub} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Provider Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Netflix, Spotify, iCloud+"
              className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Amount</label>
              <input
                type="number"
                required
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Billing Cycle</label>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as typeof frequency)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              >
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Yearly">Yearly</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Next Renewal Date</label>
            <input
              type="date"
              required
              value={nextDate}
              onChange={(e) => setNextDate(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Subscription'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
