import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Radar,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { detectFinancialAnomalies } from '../../lib/anomalyEngine';
import { apiPost } from '../../lib/apiClient';
import {
  deleteAnomaly,
  saveAnomaliesBatch,
  updateAnomalyStatus,
} from '../../lib/firestoreService';
import { formatCurrency, formatShortDate } from '../../lib/formatters';
import { AppRoute, FinancialAnomaly } from '../../types/finance';
import { Button, Card, EmptyState, SummaryStatCard } from '../ui/Primitives';

const TYPE_LABELS: Record<FinancialAnomaly['anomalyType'], string> = {
  large_amount: 'Large Outlier',
  duplicate_charge: 'Possible Duplicate',
  unusual_merchant: 'New High-Value Merchant',
  category_spike: 'Category Spike',
  pattern_shift: 'Pattern Burst',
};

const SEVERITY_STYLES: Record<FinancialAnomaly['severity'], string> = {
  high: 'bg-[#F9E4DF] text-[#7D2B1D] border-[#D99B8C]',
  medium: 'bg-[#F6E9D2] text-[#8E5311] border-[#E0C38E]',
  low: 'bg-[#E8EFE1] text-[#3F592B] border-[#C3D5B1]',
};

const STATUS_STYLES: Record<FinancialAnomaly['status'], string> = {
  pending: 'bg-[#F6E9D2] text-[#8E5311]',
  valid: 'bg-[#E4EEDB] text-[#3F592B]',
  incorrect: 'bg-[#F9E4DF] text-[#7D2B1D]',
  reviewed: 'bg-[#EDE5D6] text-[#5A3E2B]',
};

export function AnomaliesPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, transactions, anomalies } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [filter, setFilter] = useState<'all' | 'pending' | 'valid' | 'incorrect' | 'high'>('all');
  const [scanning, setScanning] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const expenseCount = useMemo(
    () => transactions.filter((t) => t.type === 'expense' && t.amount > 0).length,
    [transactions]
  );

  const stats = useMemo(() => {
    const pending = anomalies.filter((a) => a.status === 'pending').length;
    const high = anomalies.filter((a) => a.severity === 'high' && a.status === 'pending').length;
    const valid = anomalies.filter((a) => a.status === 'valid').length;
    const incorrect = anomalies.filter((a) => a.status === 'incorrect').length;
    return { pending, high, valid, incorrect };
  }, [anomalies]);

  const filteredAnomalies = useMemo(() => {
    return anomalies.filter((a) => {
      if (filter === 'all') return true;
      if (filter === 'high') return a.severity === 'high';
      return a.status === filter;
    });
  }, [anomalies, filter]);

  const handleRunScan = async () => {
    if (!user) return;
    setErrorMsg(null);
    setBanner(null);

    if (expenseCount < 3) {
      setBanner('At least 3 recorded expense transactions are needed to establish statistical baselines.');
      return;
    }

    setScanning(true);
    try {
      const detected = detectFinancialAnomalies(transactions, anomalies, currency);
      if (detected.length === 0) {
        setBanner('Scan complete — no new statistical anomalies found across your current ledger.');
        return;
      }
      const saved = await saveAnomaliesBatch(user.uid, detected);
      setBanner(`Scan complete — ${saved} new transaction anomaly flag(s) saved for your review.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save detected anomalies.');
    } finally {
      setScanning(false);
    }
  };

  const handleExplainPending = async () => {
    if (!user) return;
    setErrorMsg(null);
    setBanner(null);

    const targets = anomalies
      .filter((a) => !a.aiExplanation && (a.status === 'pending' || filter === 'all'))
      .slice(0, 10);

    if (targets.length === 0) {
      setBanner('All visible anomalies already have plain-language explanations.');
      return;
    }

    setExplaining(true);
    try {
      const res = await apiPost<{ explanations: Array<{ id: string; explanation: string }> }>(
        '/api/ai/explain-anomalies',
        {
          currency,
          anomalies: targets.map((t) => ({
            id: t.id,
            title: t.title,
            merchant: t.merchant,
            category: t.category,
            amount: t.amount,
            date: t.date,
            anomalyType: t.anomalyType,
            reason: t.reason,
          })),
        }
      );

      let updatedCount = 0;
      for (const item of res.explanations ?? []) {
        if (item.id && item.explanation) {
          await updateAnomalyStatus(user.uid, item.id, { aiExplanation: item.explanation });
          updatedCount += 1;
        }
      }
      setBanner(`Generated calm explanations for ${updatedCount} flagged item(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AI explanation request failed.');
    } finally {
      setExplaining(false);
    }
  };

  const handleTriage = async (anomaly: FinancialAnomaly, nextStatus: FinancialAnomaly['status']) => {
    if (!user) return;
    setErrorMsg(null);
    try {
      await updateAnomalyStatus(user.uid, anomaly.id, { status: nextStatus });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update anomaly status.');
    }
  };

  const handleDelete = async (anomalyId: string) => {
    if (!user) return;
    setErrorMsg(null);
    try {
      await deleteAnomaly(user.uid, anomalyId);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not remove anomaly record.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Radar className="w-5 h-5 text-[#D5851F]" />
              <h2 className="text-lg font-bold text-[#3B281B]">
                Intelligent Financial Anomaly Detection
              </h2>
            </div>
            <p className="text-xs text-[#6B5342] mt-1 max-w-2xl leading-relaxed">
              Deterministic statistical screening across your real ledger ({expenseCount} expense records) for large outliers, 72-hour double charges, unusual first-time merchants, category spikes, and pattern bursts. Flags are calm signals to review — never assumptions of fraud.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={handleExplainPending}
              disabled={explaining || anomalies.length === 0}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D5851F]" />
              {explaining ? 'Explaining...' : 'Explain Unreviewed with AI'}
            </Button>
            <Button variant="walnut" size="sm" onClick={handleRunScan} disabled={scanning}>
              <Radar className="w-3.5 h-3.5" />
              {scanning ? 'Scanning Ledger...' : 'Run Anomaly Scan'}
            </Button>
          </div>
        </div>

        {banner && (
          <div className="mt-4 p-3 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{banner}</span>
          </div>
        )}
        {errorMsg && (
          <div className="mt-4 p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs font-medium text-[#7D2B1D] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </Card>

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Pending Review"
          value={String(stats.pending)}
          subtitle={stats.pending > 0 ? 'Awaiting your confirmation' : 'Inbox clear'}
          subtitleTone={stats.pending > 0 ? 'warning' : 'positive'}
          iconBg="#D5851F"
          accent="amber"
          icon={<AlertTriangle className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="High Severity Pending"
          value={String(stats.high)}
          subtitle="Large spikes or duplicate charges"
          subtitleTone={stats.high > 0 ? 'warning' : 'neutral'}
          iconBg="#B4532A"
          accent="terracotta"
          icon={<Radar className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Confirmed Valid"
          value={String(stats.valid)}
          subtitle="Expected / legitimate spend"
          subtitleTone="positive"
          iconBg="#87A96B"
          accent="sage"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Flagged Incorrect"
          value={String(stats.incorrect)}
          subtitle={`${anomalies.length} total historical alerts`}
          subtitleTone="neutral"
          iconBg="#5A3E2B"
          accent="sage"
          icon={<ShieldCheck className="w-5 h-5" />}
        />
      </div>

      {/* Filters & Anomaly Feed */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: `All (${anomalies.length})` },
                { id: 'pending', label: `Pending (${stats.pending})` },
                { id: 'high', label: 'High Severity' },
                { id: 'valid', label: `Confirmed Valid (${stats.valid})` },
                { id: 'incorrect', label: `Marked Incorrect (${stats.incorrect})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                    : 'bg-[#EDE5D6] text-[#5A3E2B] hover:bg-[#E2D6C2]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('transactions')}>
            Open Transactions Ledger →
          </Button>
        </div>

        {expenseCount < 3 && anomalies.length === 0 ? (
          <EmptyState
            icon={<Radar className="w-6 h-6" />}
            title="Need at least 3 expense records for baseline comparison"
            description="ClearBalance never invents fake alerts. Import a bank statement or record a few expenses so statistical baselines can detect genuine outliers or duplicate charges."
            action={
              <Button variant="walnut" size="sm" onClick={() => onNavigate('statements')}>
                Import Statements
              </Button>
            }
          />
        ) : filteredAnomalies.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck className="w-6 h-6 text-[#6E8F53]" />}
            title={anomalies.length === 0 ? 'No anomalies flagged yet' : 'No anomalies in this filter'}
            description={
              anomalies.length === 0
                ? 'Click "Run Anomaly Scan" above to analyze your recorded expenses against your historical baselines.'
                : 'Try switching filter tabs or run a new scan after importing recent transactions.'
            }
            action={
              anomalies.length === 0 ? (
                <Button variant="primary" size="sm" onClick={handleRunScan} disabled={scanning}>
                  Run First Scan
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredAnomalies.map((item) => (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col lg:flex-row lg:items-start justify-between gap-4"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-bold uppercase tracking-wide ${SEVERITY_STYLES[item.severity]}`}
                    >
                      {item.severity} severity
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#E7DEC9] text-[#5A3E2B] text-[11px] font-semibold">
                      {TYPE_LABELS[item.anomalyType] ?? item.anomalyType}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize ${STATUS_STYLES[item.status]}`}
                    >
                      {item.status === 'valid'
                        ? 'Confirmed Valid'
                        : item.status === 'incorrect'
                          ? 'Flagged Incorrect'
                          : item.status}
                    </span>
                    <span className="text-[11px] text-[#7D6857]">
                      {formatShortDate(item.date)} · {item.category}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="text-sm font-bold text-[#3B281B]">{item.title}</h4>
                    <span className="text-base font-bold text-[#B44634] tabular-nums">
                      {formatCurrency(item.amount, currency)}
                    </span>
                  </div>

                  <p className="text-xs text-[#5A3E2B] leading-relaxed">{item.reason}</p>

                  {item.aiExplanation && (
                    <div className="p-3 rounded-lg bg-[#FAF6EC] border border-[#E1D7C5] text-xs text-[#3B281B] flex items-start gap-2">
                      <Sparkles className="w-3.5 h-3.5 text-[#D5851F] shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{item.aiExplanation}</p>
                    </div>
                  )}
                </div>

                {/* Triage Actions */}
                <div className="flex flex-wrap lg:flex-col items-stretch gap-1.5 shrink-0">
                  <Button
                    variant={item.status === 'valid' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => handleTriage(item, 'valid')}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Mark Valid
                  </Button>
                  <Button
                    variant={item.status === 'incorrect' ? 'danger' : 'secondary'}
                    size="sm"
                    onClick={() => handleTriage(item, 'incorrect')}
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Mark Incorrect
                  </Button>
                  {item.status === 'pending' && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleTriage(item, 'reviewed')}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Mark Reviewed
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(item.id)}
                    className="text-[#9E3828] hover:bg-[#F9E4DF]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
