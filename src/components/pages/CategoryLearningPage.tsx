import { useEffect, useMemo, useState } from 'react';
import { BookMarked, CheckCircle2, RotateCcw, Trash2, Wand2 } from 'lucide-react';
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

interface UndoRecord {
  txReverts: Array<{ id: string; prevCategory: TransactionCategory }>;
  pattern: string;
  prevRuleId: string | null;
  prevRuleCategory: TransactionCategory | null;
}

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

  const [merchantPattern, setMerchantPattern] = useState<string>(
    selectedTx ? selectedTx.merchant.split(/\s+/).slice(0, 2).join(' ').trim() : ''
  );
  const [newCategory, setNewCategory] = useState<TransactionCategory>(
    selectedTx?.category ?? 'Shopping'
  );
  const [rememberRule, setRememberRule] = useState(true);
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [undoState, setUndoState] = useState<UndoRecord | null>(null);

  useEffect(() => {
    if (preselectedTransaction) {
      setSelectedTxId(preselectedTransaction.id);
      setNewCategory(preselectedTransaction.category);
      setMerchantPattern(preselectedTransaction.merchant.split(/\s+/).slice(0, 2).join(' ').trim());
    }
  }, [preselectedTransaction]);

  useEffect(() => {
    if (selectedTx) {
      setNewCategory(selectedTx.category);
      setMerchantPattern(selectedTx.merchant.split(/\s+/).slice(0, 2).join(' ').trim() || selectedTx.merchant);
    }
  }, [selectedTxId]);

  const cleanPattern = merchantPattern.trim();

  const previewMatchingTxs = useMemo(() => {
    if (!selectedTx || !cleanPattern) return [];
    const patLower = cleanPattern.toLowerCase();
    return transactions.filter(
      (t) =>
        t.id !== selectedTx.id &&
        t.merchant.toLowerCase().includes(patLower) &&
        t.category !== newCategory
    );
  }, [selectedTx, cleanPattern, transactions, newCategory]);

  const handleSaveCorrection = async () => {
    if (!user || !selectedTx) return;
    setSaving(true);
    setSavedBanner(null);
    try {
      const pattern = cleanPattern || selectedTx.merchant.split(/\s+/).slice(0, 2).join(' ').trim() || selectedTx.merchant;
      const txReverts: Array<{ id: string; prevCategory: TransactionCategory }> = [
        { id: selectedTx.id, prevCategory: selectedTx.category },
      ];

      await updateTransactionCategory(user.uid, selectedTx.id, newCategory);

      const existingRule = categoryRules.find(
        (r) => r.merchantPattern.toLowerCase() === pattern.toLowerCase()
      );

      if (rememberRule) {
        await saveCategoryRule(user.uid, pattern, newCategory);

        if (applyToExisting && previewMatchingTxs.length > 0) {
          for (const m of previewMatchingTxs) {
            txReverts.push({ id: m.id, prevCategory: m.category });
          }
          await Promise.all(
            previewMatchingTxs.map((m) => updateTransactionCategory(user.uid, m.id, newCategory))
          );
        }
      }

      setUndoState({
        txReverts,
        pattern: rememberRule ? pattern : '',
        prevRuleId: existingRule?.id ?? null,
        prevRuleCategory: existingRule?.category ?? null,
      });

      const batchNote =
        rememberRule && applyToExisting && previewMatchingTxs.length > 0
          ? ` (+${previewMatchingTxs.length} matching ledger entries updated)`
          : '';
      setSavedBanner(
        rememberRule
          ? `Updated "${selectedTx.merchant}" to ${newCategory}${batchNote} and saved rule "${pattern}".`
          : `Updated "${selectedTx.merchant}" to ${newCategory}.`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleUndoLastAction = async () => {
    if (!user || !undoState) return;
    setUndoing(true);
    try {
      await Promise.all(
        undoState.txReverts.map((item) =>
          updateTransactionCategory(user.uid, item.id, item.prevCategory)
        )
      );
      if (undoState.pattern) {
        if (undoState.prevRuleCategory) {
          await saveCategoryRule(user.uid, undoState.pattern, undoState.prevRuleCategory);
        } else {
          const ruleToDelete = categoryRules.find(
            (r) => r.merchantPattern.toLowerCase() === undoState.pattern.toLowerCase()
          );
          if (ruleToDelete) {
            await deleteCategoryRule(user.uid, ruleToDelete.id);
          }
        }
      }
      setSavedBanner(`Reverted last categorization change (${undoState.txReverts.length} transaction(s) restored).`);
      setUndoState(null);
    } finally {
      setUndoing(false);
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

            <div className="space-y-2.5 pt-1">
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
                    Apply automatically during future imports matching the pattern below
                  </span>
                </span>
              </label>

              {rememberRule && (
                <div className="pl-6 space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5A3E2B] mb-1">
                      Editable Merchant Match Pattern
                    </label>
                    <input
                      type="text"
                      value={merchantPattern}
                      onChange={(e) => setMerchantPattern(e.target.value)}
                      maxLength={120}
                      placeholder="e.g. Swiggy"
                      className="w-full px-3 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-xs font-medium text-[#3B281B]"
                    />
                  </div>
                  <label className="flex items-center gap-2.5 text-xs text-[#4A3424] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToExisting}
                      onChange={(e) => setApplyToExisting(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#87A96B]"
                    />
                    <span>
                      Also re-categorize existing matching transactions ({previewMatchingTxs.length} match
                      {previewMatchingTxs.length === 1 ? '' : 'es'})
                    </span>
                  </label>
                </div>
              )}
            </div>

            {savedBanner && (
              <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{savedBanner}</span>
                </span>
                {undoState && (
                  <button
                    type="button"
                    onClick={handleUndoLastAction}
                    disabled={undoing}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF6EC] border border-[#9BB983] text-[#3F592B] font-semibold hover:bg-[#EDF3E6] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {undoing ? 'Undoing...' : 'Undo Last Action'}
                  </button>
                )}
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
