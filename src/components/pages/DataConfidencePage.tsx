import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileCheck,
  Info,
  Layers,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  deleteTransaction,
  saveCategoryRule,
  updateTransactionCategory,
} from '../../lib/firestoreService';
import {
  computeDataCompletenessMetrics,
  formatCurrency,
  formatShortDate,
} from '../../lib/formatters';
import {
  AppRoute,
  TRANSACTION_CATEGORIES,
  TransactionCategory,
} from '../../types/finance';
import { Button, Card, EmptyState, SummaryStatCard } from '../ui/Primitives';

export function DataConfidencePage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, transactions, recurringPayments, goals, importLogs } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const metrics = useMemo(
    () => computeDataCompletenessMetrics(profile, transactions, recurringPayments, goals),
    [profile, transactions, recurringPayments, goals]
  );

  const [categoryDrafts, setCategoryDrafts] = useState<Record<string, TransactionCategory>>({});
  const [rememberRule, setRememberRule] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleRecategorize = async (txId: string, merchant: string, fallbackCat: TransactionCategory) => {
    if (!user) return;
    const chosen = categoryDrafts[txId] ?? fallbackCat;
    setBusyId(txId);
    setNotice(null);
    try {
      await updateTransactionCategory(user.uid, txId, chosen);
      if (rememberRule && merchant.trim()) {
        await saveCategoryRule(user.uid, merchant, chosen);
      }
      setNotice(
        `Updated "${merchant}" to "${chosen}" (100% clarity)${rememberRule ? ' & saved merchant rule.' : '.'}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteDuplicate = async (txId: string, merchant: string) => {
    if (!user) return;
    setBusyId(txId);
    setNotice(null);
    try {
      await deleteTransaction(user.uid, txId);
      setNotice(`Removed duplicate ledger entry for "${merchant}".`);
    } finally {
      setBusyId(null);
    }
  };

  const clarityPct =
    metrics.totalTransactions > 0
      ? Math.round((metrics.categorizedCount / metrics.totalTransactions) * 100)
      : 0;

  return (
    <div className="space-y-5">
      {/* Rubric Banner */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-5 h-5 text-[#6E8F53]" />
              <h2 className="text-lg font-bold text-[#3B281B]">
                Financial Data Confidence & Accuracy Centre
              </h2>
            </div>
            <p className="text-xs text-[#6B5342] mt-1 max-w-3xl leading-relaxed">
              Audit completeness, missing months, low-confidence or uncategorized transactions, and potential duplicate entries directly from your persisted ledger and import audit trail.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => onNavigate('profile')}>
              Complete Profile
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('reconciliation')}>
              Reconcile Statement
            </Button>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('irregular-income')}>
              Income Volatility
            </Button>
            <Button variant="walnut" size="sm" onClick={() => onNavigate('budgets')}>
              Smart Budget Planner
            </Button>
          </div>
        </div>

        {/* Explicit Non-Probability Rubric Disclosure */}
        <div className="mt-4 p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex items-start gap-2.5 text-xs text-[#5A3E2B]">
          <Info className="w-4 h-4 text-[#D5851F] shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Completeness Rubric Coverage ({metrics.completenessScore}/100):</strong> This score is an explicit weighted deterministic rubric (30% Profile Fields · 30% Categorization Clarity · 20% Timeline Continuity · 20% Duplicate & Goal Hygiene). It measures how complete your records are — it is <strong>not</strong> a statistical probability or investment forecast.
          </p>
        </div>

        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </Card>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Completeness Rubric"
          value={`${metrics.completenessScore}/100`}
          subtitle="Weighted coverage index"
          subtitleTone={metrics.completenessScore >= 75 ? 'positive' : 'warning'}
          iconBg="#87A96B"
          accent="sage"
          icon={<ShieldCheck className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Profile Completeness"
          value={`${metrics.profileCompletenessPct}%`}
          subtitle={
            metrics.missingProfileFields.length === 0
              ? 'All 4 core fields populated'
              : `Missing ${metrics.missingProfileFields.length} field(s)`
          }
          subtitleTone={metrics.missingProfileFields.length === 0 ? 'positive' : 'warning'}
          iconBg="#5A3E2B"
          accent="sage"
          icon={<FileCheck className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Categorization Clarity"
          value={`${clarityPct}%`}
          subtitle={`${metrics.uncategorizedOtherCount} in "Other" · ${metrics.lowConfidenceTransactions.length} need review`}
          subtitleTone={metrics.lowConfidenceTransactions.length > 0 ? 'warning' : 'positive'}
          iconBg="#D5851F"
          accent="amber"
          icon={<Layers className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Ledger Hygiene Issues"
          value={String(metrics.intraLedgerDuplicates.length + metrics.missingMonthGaps.length)}
          subtitle={`${metrics.intraLedgerDuplicates.length} duplicate pairs · ${metrics.missingMonthGaps.length} gap months`}
          subtitleTone={
            metrics.intraLedgerDuplicates.length + metrics.missingMonthGaps.length > 0
              ? 'warning'
              : 'positive'
          }
          iconBg="#B4532A"
          accent="terracotta"
          icon={<AlertTriangle className="w-5 h-5" />}
        />
      </div>

      {/* Limitations & Gaps */}
      <Card>
        <h3 className="text-base font-bold text-[#3B281B] mb-3">
          Identified Coverage Limitations & Missing Month Gaps
        </h3>
        {metrics.limitations.length === 0 ? (
          <div className="p-3.5 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              No structural data gaps detected. Your profile, monthly timeline, and transaction categories are well-aligned.
            </span>
          </div>
        ) : (
          <ul className="space-y-2">
            {metrics.limitations.map((lim, idx) => (
              <li
                key={idx}
                className="p-3 rounded-xl bg-[#F6E9D2]/70 border border-[#E0C38E] text-xs text-[#6B4512] flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-[#D5851F] shrink-0 mt-0.5" />
                <span>{lim}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Remediation Workbench: Uncategorized / Low Confidence + Duplicates */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-base font-bold text-[#3B281B]">
                Inline Category Remediation ({metrics.lowConfidenceTransactions.length})
              </h3>
              <p className="text-xs text-[#6B5342]">
                Transactions categorized as "Other" or below 85% extraction confidence.
              </p>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-[#5A3E2B] cursor-pointer">
              <input
                type="checkbox"
                checked={rememberRule}
                onChange={(e) => setRememberRule(e.target.checked)}
                className="accent-[#6E8F53]"
              />
              Remember merchant rule
            </label>
          </div>

          {metrics.lowConfidenceTransactions.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6 text-[#6E8F53]" />}
              title="All transactions clearly categorized"
              description="Zero transactions currently sit in 'Other' or below 85% confidence."
            />
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {metrics.lowConfidenceTransactions.slice(0, 20).map((tx) => {
                const selectedCat =
                  categoryDrafts[tx.id] ??
                  (tx.category === 'Other' ? 'Shopping' : tx.category);
                return (
                  <div
                    key={tx.id}
                    className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#3B281B] truncate">{tx.merchant}</p>
                      <p className="text-[11px] text-[#6B5342] tabular-nums">
                        {formatShortDate(tx.date)} · {formatCurrency(tx.amount, currency)} · Confidence {tx.confidence}% · Currently "{tx.category}"
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={selectedCat}
                        onChange={(e) =>
                          setCategoryDrafts((prev) => ({
                            ...prev,
                            [tx.id]: e.target.value as TransactionCategory,
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-xs text-[#3B281B]"
                      >
                        {TRANSACTION_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={busyId === tx.id}
                        onClick={() => handleRecategorize(tx.id, tx.merchant, selectedCat)}
                      >
                        {busyId === tx.id ? 'Saving...' : 'Fix'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5">
          <h3 className="text-base font-bold text-[#3B281B] mb-1">
            Intra-Ledger Duplicate Pairs ({metrics.intraLedgerDuplicates.length})
          </h3>
          <p className="text-xs text-[#6B5342] mb-3">
            Entries sharing the exact same date, merchant, and amount.
          </p>

          {metrics.intraLedgerDuplicates.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck className="w-6 h-6 text-[#6E8F53]" />}
              title="No duplicate entries detected"
              description="Your transaction ledger contains no identical date/amount/merchant duplicates."
            />
          ) : (
            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
              {metrics.intraLedgerDuplicates.map(([first, dupe]) => (
                <div
                  key={`${first.id}-${dupe.id}`}
                  className="p-3 rounded-xl bg-[#F9E4DF]/60 border border-[#D99B8C] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[#3B281B] truncate">{dupe.merchant}</p>
                    <p className="text-[11px] text-[#7D2B1D] tabular-nums">
                      {formatShortDate(dupe.date)} · {formatCurrency(dupe.amount, currency)} (2 matching entries)
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={busyId === dupe.id}
                    onClick={() => handleDeleteDuplicate(dupe.id, dupe.merchant)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove Duplicate
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Import Audit Logs */}
      <Card>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">Statement & SMS Import Audit Logs</h3>
            <p className="text-xs text-[#6B5342]">
              Persistent history of every uploaded document, duplicates skipped, and non-financial rejections.
            </p>
          </div>
          <span className="text-xs text-[#6B5342]">{importLogs.length} log(s)</span>
        </div>

        {importLogs.length === 0 ? (
          <p className="text-xs text-[#6B5342] py-4">
            No statement import audit logs recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E1D7C5] text-[#6B5342]">
                  <th className="py-2 pr-3 font-semibold">Document / Source</th>
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Imported / Dups</th>
                  <th className="py-2 font-semibold">Audit Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D3]">
                {importLogs.slice(0, 20).map((log) => (
                  <tr key={log.id} className="text-[#3B281B]">
                    <td className="py-2.5 pr-3 font-semibold">{log.fileName}</td>
                    <td className="py-2.5 pr-3 uppercase text-[#6B5342]">{log.source}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          log.status === 'success'
                            ? 'bg-[#E4EEDB] text-[#3F592B]'
                            : log.status === 'partial'
                              ? 'bg-[#F6E9D2] text-[#8E5311]'
                              : 'bg-[#F9E4DF] text-[#7D2B1D]'
                        }`}
                      >
                        {log.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {log.importedCount} saved · {log.duplicateCount} dup · {log.skippedCount} skipped
                    </td>
                    <td className="py-2.5 text-[#6B5342]">{log.summaryNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
