import { useEffect, useState } from 'react';
import { BookMarked, CheckCircle2, Trash2, Wand2 } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  deleteCategoryRule,
  saveCategoryRule,
  updateTransactionCategory,
} from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import {
  Transaction,
  TransactionCategory,
  TRANSACTION_CATEGORIES,
} from '../../types/finance';
import { Button, Card, EmptyState } from '../ui/Primitives';

export function CategoryLearningPage({
  preselectedTransaction,
}: {
  preselectedTransaction: Transaction | null;
}) {
  const { user, profile, transactions, categoryRules } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [selectedTxId, setSelectedTxId] = useState<string>(
    preselectedTransaction?.id ?? transactions[0]?.id ?? ''
  );
  const selectedTx =
    transactions.find((t) => t.id === selectedTxId) ?? preselectedTransaction ?? transactions[0] ?? null;

  const [newCategory, setNewCategory] = useState<TransactionCategory>(
    selectedTx?.category ?? 'Shopping'
  );
  const [rememberRule, setRememberRule] = useState(true);
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedTransaction) {
      setSelectedTxId(preselectedTransaction.id);
      setNewCategory(preselectedTransaction.category);
    }
  }, [preselectedTransaction]);

  useEffect(() => {
    if (selectedTx) {
      setNewCategory(selectedTx.category);
    }
  }, [selectedTxId]);

  const handleSaveCorrection = async () => {
    if (!user || !selectedTx) return;
    setSaving(true);
    setSavedBanner(null);
    try {
      await updateTransactionCategory(user.uid, selectedTx.id, newCategory);

      if (rememberRule) {
        const pattern = selectedTx.merchant.split(/\s+/).slice(0, 2).join(' ').trim() || selectedTx.merchant;
        await saveCategoryRule(user.uid, pattern, newCategory);

        if (applyToExisting) {
          const matching = transactions.filter(
            (t) =>
              t.id !== selectedTx.id &&
              t.merchant.toLowerCase().includes(pattern.toLowerCase()) &&
              t.category !== newCategory
          );
          await Promise.all(
            matching.map((m) => updateTransactionCategory(user.uid, m.id, newCategory))
          );
        }
      }

      setSavedBanner(
        rememberRule
          ? `Updated "${selectedTx.merchant}" to ${newCategory} and saved rule for future imports.`
          : `Updated "${selectedTx.merchant}" to ${newCategory}.`
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left: Transaction Correction Panel */}
      <Card className="lg:col-span-6">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-8 h-8 rounded-lg bg-[#E6DEC9] text-[#5A3E2B] flex items-center justify-center">
            <Wand2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#3B281B]">Category Correction Panel</h2>
            <p className="text-xs text-[#6B5342]">
              Correct a misclassified merchant and teach ClearBalance permanently.
            </p>
          </div>
        </div>

        {!selectedTx ? (
          <EmptyState
            icon={<Wand2 className="w-5 h-5" />}
            title="No transactions available"
            description="Record or import transactions first to customize merchant categorization rules."
          />
        ) : (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Select Transaction
              </label>
              <select
                value={selectedTx.id}
                onChange={(e) => setSelectedTxId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm text-[#3B281B]"
              >
                {transactions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.merchant} · {formatCurrency(t.amount, currency)} ({formatDisplayDate(t.date)})
                  </option>
                ))}
              </select>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FAF6EC] border border-[#DFD5C3] flex items-center justify-between">
              <div>
                <p className="text-sm font-bold text-[#3B281B]">{selectedTx.merchant}</p>
                <p className="text-xs text-[#6B5342]">
                  {formatDisplayDate(selectedTx.date)} · Current category:{' '}
                  <strong>{selectedTx.category}</strong>
                </p>
              </div>
              <span className="text-base font-bold text-[#3B281B] tabular-nums">
                {formatCurrency(selectedTx.amount, currency)}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Change To New Category
              </label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as TransactionCategory)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm font-medium text-[#3B281B]"
              >
                {TRANSACTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2.5 text-sm text-[#3B281B] cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberRule}
                  onChange={(e) => setRememberRule(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#5A3E2B]"
                />
                <span>
                  <strong>Remember this rule</strong>
                  <span className="block text-xs text-[#6B5342]">
                    Apply automatically to future {selectedTx.merchant.split(/\s+/).slice(0, 2).join(' ')} transactions
                  </span>
                </span>
              </label>

              {rememberRule && (
                <label className="flex items-center gap-2.5 text-xs text-[#4A3424] pl-6 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyToExisting}
                    onChange={(e) => setApplyToExisting(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#87A96B]"
                  />
                  <span>Also re-categorize existing matching transactions</span>
                </label>
              )}
            </div>

            {savedBanner && (
              <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{savedBanner}</span>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <Button variant="primary" onClick={handleSaveCorrection} disabled={saving}>
                {saving ? 'Saving Correction...' : 'Save Correction'}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Right: Learned Rules List */}
      <Card className="lg:col-span-6">
        <div className="flex items-center gap-2 mb-4">
          <div className="w-8 h-8 rounded-lg bg-[#DCE6D0] text-[#5A7B41] flex items-center justify-center">
            <BookMarked className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#3B281B]">
              Previously Learned Rules ({categoryRules.length})
            </h2>
            <p className="text-xs text-[#6B5342]">
              Rules applied automatically during manual entry and statement imports.
            </p>
          </div>
        </div>

        {categoryRules.length === 0 ? (
          <EmptyState
            icon={<BookMarked className="w-5 h-5" />}
            title="No learned rules yet"
            description="Correct a transaction on the left with 'Remember this rule' checked to build your personalized rulebook."
          />
        ) : (
          <div className="divide-y divide-[#E2D8C6]">
            {categoryRules.map((rule) => {
              const matchCount = transactions.filter((t) =>
                t.merchant.toLowerCase().includes(rule.merchantPattern.toLowerCase())
              ).length;
              return (
                <div key={rule.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#3B281B]">
                      "{rule.merchantPattern}" → <span className="text-[#5A7B41]">{rule.category}</span>
                    </p>
                    <p className="text-xs text-[#7D6857]">
                      Matches {matchCount} transaction{matchCount === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => user && deleteCategoryRule(user.uid, rule.id)}
                    aria-label={`Delete rule ${rule.merchantPattern}`}
                    className="p-2 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
