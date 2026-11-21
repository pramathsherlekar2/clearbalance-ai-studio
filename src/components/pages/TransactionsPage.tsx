import React, { useMemo, useState } from 'react';
import { Plus, Search, SlidersHorizontal, Trash2, Wand2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { addTransaction, deleteTransaction } from '../../lib/firestoreService';
import { CATEGORY_COLORS, formatCurrency, formatDisplayDate } from '../../lib/formatters';
import {
  AppRoute,
  Transaction,
  TransactionCategory,
  TRANSACTION_CATEGORIES,
} from '../../types/finance';
import { Button, Card, EmptyState, Modal } from '../ui/Primitives';

interface TransactionsPageProps {
  initialCategoryFilter?: TransactionCategory | 'All';
  onNavigate: (route: AppRoute) => void;
  onSelectForCorrection: (tx: Transaction) => void;
}

export function TransactionsPage({
  initialCategoryFilter = 'All',
  onNavigate,
  onSelectForCorrection,
}: TransactionsPageProps) {
  const { user, profile, transactions, categoryRules } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [categoryFilter, setCategoryFilter] = useState<TransactionCategory | 'All'>(initialCategoryFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  // Add transaction form
  const [merchant, setMerchant] = useState('');
  const [amount, setAmount] = useState('');
  const [txType, setTxType] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState<TransactionCategory>('Food & Dining');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [isRecurring, setIsRecurring] = useState(false);
  const [saving, setSaving] = useState(false);

  const suggestCategoryFromMerchant = (name: string): TransactionCategory | null => {
    const lower = name.toLowerCase().trim();
    if (!lower) return null;
    const rule = categoryRules.find((r) => lower.includes(r.merchantPattern.toLowerCase()));
    if (rule) return rule.category;
    if (/swiggy|zomato|cafe|coffee|restaurant|dining|grocer/i.test(lower)) return 'Food & Dining';
    if (/rent|electric|water|broadband|wifi|gas|emi|mortgage/i.test(lower)) return 'Rent & Bills';
    if (/amazon|flipkart|myntra|mall|store|apple/i.test(lower)) return 'Shopping';
    if (/uber|ola|flight|indigo|metro|fuel|petrol|hotel/i.test(lower)) return 'Travel';
    if (/netflix|spotify|adobe|prime|youtube|icloud/i.test(lower)) return 'Subscriptions';
    if (/salary|payroll|dividend|refund/i.test(lower)) return 'Salary';
    return null;
  };

  const filtered = useMemo(() => {
    return transactions.filter((t) => {
      if (typeFilter !== 'all' && t.type !== typeFilter) return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchMerchant = t.merchant.toLowerCase().includes(q);
        const matchCat = t.category.toLowerCase().includes(q);
        const matchNotes = t.notes.toLowerCase().includes(q);
        if (!matchMerchant && !matchCat && !matchNotes) return false;
      }
      return true;
    });
  }, [transactions, typeFilter, categoryFilter, searchQuery]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !merchant.trim() || !Number(amount)) return;
    setSaving(true);
    try {
      await addTransaction(user.uid, {
        merchant: merchant.trim(),
        amount: Math.abs(Number(amount)),
        type: txType,
        category,
        date,
        confidence: 96,
        source: 'manual',
        notes: notes.trim(),
        isRecurring,
      });
      setMerchant('');
      setAmount('');
      setNotes('');
      setIsRecurring(false);
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-5">
          <div className="inline-flex p-1 bg-[#E5DBC9] rounded-xl self-start">
            {(['all', 'income', 'expense'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTypeFilter(tab)}
                className={`px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  typeFilter === tab
                    ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                    : 'text-[#5A3E2B] hover:bg-[#DBD0BC]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
            <div className="relative flex-1 sm:flex-initial sm:w-64">
              <Search className="w-4 h-4 text-[#7D6857] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] focus:outline-none focus:border-[#5A3E2B]"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as TransactionCategory | 'All')}
              aria-label="Filter by category"
              className="px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-xs font-medium text-[#3B281B] cursor-pointer"
            >
              <option value="All">All Categories</option>
              {TRANSACTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <Button variant="walnut" size="sm" onClick={() => setModalOpen(true)}>
              <Plus className="w-4 h-4" />
              Add Transaction
            </Button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<SlidersHorizontal className="w-5 h-5" />}
            title="No matching transactions"
            description={
              transactions.length === 0
                ? 'Import a bank statement or record your first transaction to begin automatic categorization.'
                : 'Try clearing your search or category filters.'
            }
            action={
              transactions.length === 0 ? (
                <div className="flex items-center gap-2.5">
                  <Button variant="primary" size="sm" onClick={() => onNavigate('statements')}>
                    Import Statement
                  </Button>
                  <Button variant="walnut" size="sm" onClick={() => setModalOpen(true)}>
                    Add Transaction
                  </Button>
                </div>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setTypeFilter('all');
                    setCategoryFilter('All');
                    setSearchQuery('');
                  }}
                >
                  Reset Filters
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#DFD5C3] text-xs font-semibold text-[#6B5342]">
                  <th className="py-3 pr-3">Date</th>
                  <th className="py-3 pr-3">Merchant</th>
                  <th className="py-3 pr-3">Category</th>
                  <th className="py-3 pr-3">Confidence</th>
                  <th className="py-3 pr-3 text-right">Amount</th>
                  <th className="py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DEC9]">
                {filtered.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#EAE1D0]/60 transition-colors">
                    <td className="py-3 pr-3 whitespace-nowrap text-xs text-[#6B5342] tabular-nums">
                      {formatDisplayDate(tx.date)}
                    </td>
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-[#3B281B]">{tx.merchant}</div>
                      {tx.notes && <div className="text-xs text-[#7D6857] truncate max-w-xs">{tx.notes}</div>}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-[#FAF6EC]"
                        style={{ backgroundColor: CATEGORY_COLORS[tx.category] ?? '#87A96B' }}
                      >
                        {tx.category}
                      </span>
                    </td>
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 h-1.5 rounded-full bg-[#DFD5C3] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#87A96B]"
                            style={{ width: `${tx.confidence}%` }}
                          />
                        </div>
                        <span className="text-xs font-mono text-[#6B5342] tabular-nums">
                          {tx.confidence}%
                        </span>
                      </div>
                    </td>
                    <td
                      className={`py-3 pr-3 text-right font-bold tabular-nums whitespace-nowrap ${
                        tx.type === 'income' ? 'text-[#5A7B41]' : 'text-[#3B281B]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectForCorrection(tx)}
                          title="Correct category & create learning rule"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E6DEC9] hover:bg-[#DAD0B8] text-xs font-medium text-[#5A3E2B] cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          Correct
                        </button>
                        <button
                          type="button"
                          onClick={() => user && deleteTransaction(user.uid, tx.id)}
                          aria-label={`Delete ${tx.merchant}`}
                          className="p-1.5 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Transaction">
        <form onSubmit={handleAdd} className="space-y-4">
          <div className="grid grid-cols-2 gap-2 p-1 bg-[#E5DBC9] rounded-xl">
            <button
              type="button"
              onClick={() => setTxType('expense')}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                txType === 'expense' ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => {
                setTxType('income');
                setCategory('Salary');
              }}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                txType === 'income' ? 'bg-[#87A96B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
              }`}
            >
              Income
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Merchant / Payee</label>
            <input
              type="text"
              required
              value={merchant}
              onChange={(e) => {
                const val = e.target.value;
                setMerchant(val);
                const suggested = suggestCategoryFromMerchant(val);
                if (suggested) setCategory(suggested);
              }}
              placeholder="e.g. Swiggy, Amazon, Salary Credit"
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
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Date</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
              Category (auto-suggested)
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as TransactionCategory)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            >
              {TRANSACTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional memo"
              className="w-full px-3.5 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-[#4A3424] cursor-pointer">
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={(e) => setIsRecurring(e.target.checked)}
              className="w-4 h-4 accent-[#5A3E2B]"
            />
            Mark as recurring monthly/periodic payment
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Transaction'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
