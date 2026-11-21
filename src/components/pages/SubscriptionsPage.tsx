import React, { useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  History,
  Plus,
  Trash2,
  TrendingUp,
  Tv,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  addRecurringPayment,
  deleteRecurringPayment,
  updateRecurringStatus,
} from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import { normalizeMerchantSignature } from '../../lib/statementParser';
import { RecurringPayment } from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

export function SubscriptionsPage() {
  const { user, profile, recurringPayments, transactions, model } = useFinance();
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

  const [cancelTarget, setCancelTarget] = useState<RecurringPayment | null>(null);
  const [historyTarget, setHistoryTarget] = useState<RecurringPayment | null>(null);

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

  const getMatchedTransactions = (subName: string) => {
    const norm = normalizeMerchantSignature(subName);
    const tokens = norm.split(' ').filter((t) => t.length >= 3);
    if (tokens.length === 0) return [];
    return transactions.filter((tx) => {
      const txNorm = normalizeMerchantSignature(tx.merchant);
      if (txNorm.includes(norm) || norm.includes(txNorm)) return true;
      return tokens.filter((tok) => txNorm.includes(tok)).length >= Math.min(2, tokens.length);
    });
  };

  const historyMatches = historyTarget ? getMatchedTransactions(historyTarget.name) : [];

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
            const annualCost =
              sub.frequency === 'Yearly'
                ? sub.amount
                : sub.frequency === 'Quarterly'
                  ? sub.amount * 4
                  : sub.amount * 12;
            const matchedTxCount = getMatchedTransactions(sub.name).length;
            const confidenceText =
              matchedTxCount >= 2 ? `Detected (${matchedTxCount} tx)` : matchedTxCount === 1 ? '1 ledger match' : 'Manual entry';

            return (
              <Card key={sub.id} className="flex flex-col justify-between gap-3">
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
                    <span
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        sub.status === 'Active' || sub.status === 'Fixed'
                          ? 'bg-[#DCE6D0] text-[#4A6833]'
                          : sub.status === 'Cancelled'
                            ? 'bg-[#F9E4DF] text-[#8B3221]'
                            : 'bg-[#E2D8C6] text-[#6B5342]'
                      }`}
                    >
                      {sub.status}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between">
                    <div>
                      <span className="text-2xl font-bold text-[#3B281B] tabular-nums">
                        {formatCurrency(sub.amount, currency)}
                      </span>
                      <span className="text-xs text-[#7D6857] ml-1">/{sub.frequency.toLowerCase()}</span>
                    </div>
                    <span className="text-xs font-semibold text-[#5A3E2B] tabular-nums">
                      {formatCurrency(annualCost, currency)}/yr
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-md bg-[#EAE0CE] text-[#5A3E2B] font-semibold">
                      {confidenceText}
                    </span>
                    {sub.usageConfirmed === 'used' && (
                      <span className="px-2 py-0.5 rounded-md bg-[#DCE6D0] text-[#4A6833] font-semibold">
                        Used recently
                      </span>
                    )}
                    {sub.usageConfirmed === 'unused' && (
                      <span className="px-2 py-0.5 rounded-md bg-[#F7EAD7] text-[#8C5214] font-semibold">
                        Confirmed unused
                      </span>
                    )}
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
                          <span>Potentially unused: confirm whether still active</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Usage verification & explicit lifecycle actions */}
                <div className="pt-3 border-t border-[#E2D8C6] space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        user &&
                        updateRecurringStatus(user.uid, sub.id, sub.status, {
                          usageConfirmed: 'used',
                          potentiallyUnused: false,
                        })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-semibold cursor-pointer ${
                        sub.usageConfirmed === 'used'
                          ? 'bg-[#DCE6D0] border-[#87A96B] text-[#3F592B]'
                          : 'bg-[#FAF6EC] border-[#D8CCB7] text-[#5A3E2B] hover:bg-[#EDE5D6]'
                      }`}
                    >
                      <Check className="w-3 h-3" /> Used recently
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        user &&
                        updateRecurringStatus(user.uid, sub.id, sub.status, {
                          usageConfirmed: 'unused',
                          potentiallyUnused: true,
                        })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border font-semibold cursor-pointer ${
                        sub.usageConfirmed === 'unused'
                          ? 'bg-[#F7EAD7] border-[#D5851F] text-[#8C5214]'
                          : 'bg-[#FAF6EC] border-[#D8CCB7] text-[#5A3E2B] hover:bg-[#EDE5D6]'
                      }`}
                    >
                      Unused
                    </button>
                    <button
                      type="button"
                      onClick={() => setHistoryTarget(sub)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EAE0CE] hover:bg-[#DBD0B8] text-[#5A3E2B] font-semibold cursor-pointer ml-auto"
                    >
                      <History className="w-3 h-3" /> History
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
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
                        className="px-2.5 py-1 rounded-lg bg-[#FAF6EC] border border-[#D8CCB7] text-[#5A3E2B] font-semibold hover:bg-[#EDE5D6] cursor-pointer"
                      >
                        {sub.status === 'Active' ? 'Pause' : 'Resume'}
                      </button>
                      {sub.status !== 'Cancelled' && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(sub)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F9E4DF] text-[#8B3221] font-semibold hover:bg-[#F3D1C9] cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => user && deleteRecurringPayment(user.uid, sub.id)}
                      aria-label={`Delete ${sub.name}`}
                      className="p-1.5 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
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

      {/* Cancel Subscription Explicit Confirmation Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Confirm Subscription Cancellation"
      >
        {cancelTarget && (
          <div className="space-y-4 text-sm text-[#3B281B]">
            <p className="text-[#4A3424]">
              Mark <strong>{cancelTarget.name}</strong> ({formatCurrency(cancelTarget.amount, currency)}/{cancelTarget.frequency.toLowerCase()}) as <strong>Cancelled</strong>? This excludes it from future monthly subscription projections without deleting your historical transactions.
            </p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setCancelTarget(null)}>
                Keep Active
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={async () => {
                  if (user && cancelTarget) {
                    await updateRecurringStatus(user.uid, cancelTarget.id, 'Cancelled', {
                      potentiallyUnused: false,
                    });
                    setCancelTarget(null);
                  }
                }}
              >
                Confirm Cancellation
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Subscription Payment History Modal */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Charge History — ${historyTarget?.name ?? ''}`}
      >
        {historyMatches.length === 0 ? (
          <p className="text-sm text-[#6B5342]">
            No matching charges found in your transaction ledger yet. Next renewal:{' '}
            <strong>{historyTarget ? formatDisplayDate(historyTarget.nextDate) : ''}</strong>.
          </p>
        ) : (
          <div className="divide-y divide-[#E2D8C6]">
            {historyMatches.map((tx) => (
              <div key={tx.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-medium text-[#3B281B]">{tx.merchant}</p>
                  <p className="text-xs text-[#7D6857]">{formatDisplayDate(tx.date)}</p>
                </div>
                <span className="font-bold text-[#3B281B] tabular-nums">
                  {formatCurrency(tx.amount, currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Add Subscription Modal */}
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
