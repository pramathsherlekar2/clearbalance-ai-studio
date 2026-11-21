import React, { useMemo, useState } from 'react';
import { CalendarClock, Home, Plus, Repeat, Trash2, TrendingUp, Wallet, Zap } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  addRecurringPayment,
  deleteRecurringPayment,
} from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import { normalizeMerchantSignature } from '../../lib/statementParser';
import { AppRoute, RecurringPayment } from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

function matchRecurringTransactions(name: string, transactions: ReturnType<typeof useFinance>['transactions']) {
  const norm = normalizeMerchantSignature(name);
  const tokens = norm.split(' ').filter((t) => t.length >= 3);
  if (tokens.length === 0) return [];
  return transactions.filter((tx) => {
    const txNorm = normalizeMerchantSignature(tx.merchant);
    if (txNorm.includes(norm) || norm.includes(txNorm)) return true;
    const matchedTokens = tokens.filter((tok) => txNorm.includes(tok));
    return matchedTokens.length >= Math.min(2, tokens.length);
  });
}

export function RecurringPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, recurringPayments, transactions, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [filterKind, setFilterKind] = useState<'all' | 'rent' | 'bill' | 'emi' | 'subscription'>('all');
  const [selectedHistoryItem, setSelectedHistoryItem] = useState<RecurringPayment | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [kind, setKind] = useState<'rent' | 'bill' | 'emi' | 'subscription'>('bill');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<'Monthly' | 'Quarterly' | 'Yearly'>('Monthly');
  const [nextDate, setNextDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);

  // Separate Expected Recurring Income (synced from Profile) from expense obligations
  const recurringIncomeItems = useMemo(
    () => recurringPayments.filter((r) => r.kind === 'income'),
    [recurringPayments]
  );
  const obligationPayments = useMemo(
    () => recurringPayments.filter((r) => r.kind !== 'income'),
    [recurringPayments]
  );

  const filtered = useMemo(() => {
    if (filterKind === 'all') return obligationPayments;
    return obligationPayments.filter((r) => r.kind === filterKind);
  }, [obligationPayments, filterKind]);

  const rentAndBillsTotal = obligationPayments
    .filter((r) => r.kind === 'rent' || r.kind === 'bill')
    .reduce((s, r) => s + r.amount, 0);
  const emiTotal = obligationPayments
    .filter((r) => r.kind === 'emi')
    .reduce((s, r) => s + r.amount, 0);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !name.trim() || !Number(amount)) return;
    setSaving(true);
    try {
      await addRecurringPayment(user.uid, {
        name: name.trim(),
        kind,
        amount: Math.max(1, Number(amount)),
        previousAmount: Math.max(1, Number(amount)),
        frequency,
        nextDate,
        status: kind === 'subscription' ? 'Active' : 'Fixed',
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

  const matchingHistory = selectedHistoryItem
    ? matchRecurringTransactions(selectedHistoryItem.name, transactions)
    : [];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <SummaryStatCard
          title="Total Monthly Commitments"
          value={formatCurrency(model.monthlyRecurringTotal, currency)}
          subtitle={`${obligationPayments.length} tracked recurring outflows`}
          iconBg="#5A3E2B"
          icon={<Repeat className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Rent & Utility Bills"
          value={formatCurrency(rentAndBillsTotal, currency)}
          subtitle="Fixed housing & utilities"
          iconBg="#87A96B"
          icon={<Home className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="EMI & SIP Outflows"
          value={formatCurrency(emiTotal, currency)}
          subtitle="Scheduled monthly installments"
          iconBg="#D5851F"
          icon={<CalendarClock className="w-5 h-5" />}
        />
      </div>

      {recurringIncomeItems.length > 0 && (
        <Card className="bg-[#EEF2E7] border-[#B9CCA7]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#87A96B] text-[#FAF6EC] flex items-center justify-center shrink-0">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <p className="text-sm font-bold text-[#3B281B]">
                  Expected Recurring Income — {recurringIncomeItems[0].name}
                </p>
                <p className="text-xs text-[#4E6B36]">
                  Synced from Financial Profile · Next expected: {formatDisplayDate(recurringIncomeItems[0].nextDate)} (kept separate from expense commitments)
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-base font-bold text-[#4A6833] tabular-nums">
                +{formatCurrency(recurringIncomeItems.reduce((s, r) => s + r.amount, 0), currency)}/mo
              </span>
              <Button variant="secondary" size="sm" onClick={() => onNavigate('profile')}>
                Edit Salary
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="inline-flex flex-wrap p-1 bg-[#E5DBC9] rounded-xl gap-1">
            {(
              [
                ['all', 'All Outflows'],
                ['rent', 'Rent'],
                ['bill', 'Bills'],
                ['emi', 'EMI'],
                ['subscription', 'Subscriptions'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterKind(k)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  filterKind === k ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2.5">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('subscriptions')}>
              Open Subscription Monitor →
            </Button>
            <Button variant="walnut" size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="w-4 h-4" />
              Add Recurring
            </Button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Repeat className="w-5 h-5" />}
            title="No recurring payments in this category"
            description="Add your rent, utilities, EMIs, or subscriptions so ClearBalance can project upcoming outflows."
            action={
              <Button variant="walnut" size="sm" onClick={() => setModalOpen(true)}>
                Add Recurring Payment
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-[#E2D8C6]">
            {filtered.map((item) => {
              const delta = item.previousAmount > 0 ? item.amount - item.previousAmount : 0;
              return (
                <div
                  key={item.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#E7DEC9] text-[#5A3E2B] flex items-center justify-center shrink-0">
                      {item.kind === 'rent' ? (
                        <Home className="w-4 h-4" />
                      ) : item.kind === 'bill' ? (
                        <Zap className="w-4 h-4" />
                      ) : (
                        <Repeat className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold text-[#3B281B]">{item.name}</p>
                        <span className="text-xs font-medium text-[#7D6857]">· {item.frequency}</span>
                        {(() => {
                          const matchesCount = matchRecurringTransactions(item.name, transactions).length;
                          const confidenceLabel =
                            matchesCount >= 2 ? `High Confidence (${matchesCount} tx)` : matchesCount === 1 ? 'Verified (1 tx)' : 'Scheduled';
                          return (
                            <span className="px-2 py-0.5 rounded-md bg-[#EAE0CE] text-[10px] font-semibold text-[#5A3E2B]">
                              {confidenceLabel}
                            </span>
                          );
                        })()}
                        {item.priceIncreased && delta > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B4532A]">
                            <TrendingUp className="w-3 h-3" />+{formatCurrency(delta, currency)} increase
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#6B5342]">
                        Next expected date: {formatDisplayDate(item.nextDate)} · Status: {item.status}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-3">
                    <span className="text-base font-bold text-[#3B281B] tabular-nums">
                      {formatCurrency(item.amount, currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedHistoryItem(item)}
                      className="px-2.5 py-1 rounded-lg bg-[#E6DEC9] hover:bg-[#DBD0B8] text-xs font-medium text-[#5A3E2B] cursor-pointer"
                    >
                      History
                    </button>
                    <button
                      type="button"
                      onClick={() => user && deleteRecurringPayment(user.uid, item.id)}
                      aria-label={`Delete ${item.name}`}
                      className="p-1.5 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(selectedHistoryItem)}
        onClose={() => setSelectedHistoryItem(null)}
        title={`Payment History — ${selectedHistoryItem?.name ?? ''}`}
      >
        {matchingHistory.length === 0 ? (
          <p className="text-sm text-[#6B5342]">
            No matching historical ledger entries found yet. Current amount:{' '}
            <strong>
              {selectedHistoryItem ? formatCurrency(selectedHistoryItem.amount, currency) : ''}
            </strong>
            .
          </p>
        ) : (
          <div className="divide-y divide-[#E2D8C6]">
            {matchingHistory.map((tx) => (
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Add Recurring Payment">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Apartment Rent, Home Loan EMI"
              className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Type</label>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as typeof kind)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              >
                <option value="rent">Rent</option>
                <option value="bill">Utility Bill</option>
                <option value="emi">Loan / SIP EMI</option>
                <option value="subscription">Subscription</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Frequency</label>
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
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Next Due Date</label>
              <input
                type="date"
                required
                value={nextDate}
                onChange={(e) => setNextDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Payment'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
