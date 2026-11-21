import { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { ApiError, apiPost } from '../../lib/apiClient';
import {
  addSpendingNudgeIfUnique,
  deleteNudge,
  dismissNudge,
  markAllNudgesAsRead,
  markNudgeAsRead,
} from '../../lib/firestoreService';
import { buildFinancialContextForAI } from '../../lib/formatters';
import { AppRoute } from '../../types/finance';
import { Button, Card, EmptyState } from '../ui/Primitives';

const VALID_APP_ROUTES: AppRoute[] = [
  'dashboard',
  'transactions',
  'category-learning',
  'statements',
  'recurring',
  'subscriptions',
  'calendar',
  'profile',
  'goals',
  'debt-planner',
  'what-if',
  'life-event',
  'anomalies',
  'data-confidence',
  'household',
  'reports',
  'learn',
  'financial-twin',
  'nudges',
  'settings',
];

export function NudgesPage({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { user, profile, nudges, transactions, recurringPayments, goals, model } = useFinance();
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const activeNudges = nudges.filter((n) => !n.dismissed);
  const unreadIds = activeNudges.filter((n) => !n.read).map((n) => n.id);

  const handleGenerateAiNudges = async () => {
    if (!user) return;
    setGenerating(true);
    setError(null);
    setStatusMsg(null);
    try {
      const ctx = buildFinancialContextForAI(profile, transactions, recurringPayments, goals, model);
      const data = await apiPost<{
        nudges: Array<{
          title: string;
          category: string;
          message: string;
          severity: 'warning' | 'positive' | 'info';
          deviationPercent: number;
        }>;
      }>('/api/ai/insight', { financialContext: ctx });

      let createdCount = 0;
      for (const n of data.nudges ?? []) {
        const sev = n.severity === 'warning' || n.severity === 'positive' ? n.severity : 'info';
        const route: AppRoute =
          n.category.toLowerCase().includes('subscription')
            ? 'subscriptions'
            : sev === 'warning'
              ? 'what-if'
              : 'transactions';

        const added = await addSpendingNudgeIfUnique(
          user.uid,
          {
            title: n.title || 'Spending Observation',
            category: n.category || 'General',
            message: n.message,
            severity: sev,
            deviationPercent: Number(n.deviationPercent) || 0,
            dismissed: false,
            read: false,
            relatedRoute: route,
          },
          nudges
        );
        if (added) createdCount++;
      }

      setStatusMsg(
        createdCount > 0
          ? `Added ${createdCount} new spending drift nudge(s).`
          : 'No new duplicate nudges were added — your existing alerts are already up to date.'
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setError(`${err.message} (HTTP ${err.status})`);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to generate spending drift nudges.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const resolveRoute = (raw?: string, isWarning?: boolean): AppRoute => {
    if (raw && VALID_APP_ROUTES.includes(raw as AppRoute)) {
      return raw as AppRoute;
    }
    return isWarning ? 'what-if' : 'transactions';
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#3B281B]">Spending Alerts & Drift Nudges</h2>
          <p className="text-xs sm:text-sm text-[#6B5342]">
            {unreadIds.length} unread alert(s) · Compare category velocity against your historical baseline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {unreadIds.length > 0 && user && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => markAllNudgesAsRead(user.uid, unreadIds)}
            >
              <CheckCheck className="w-4 h-4 text-[#5A7B41]" />
              Mark All Read ({unreadIds.length})
            </Button>
          )}
          <Button variant="walnut" size="sm" onClick={handleGenerateAiNudges} disabled={generating}>
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analyzing Drift...
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                Analyze Spending Drift
              </>
            )}
          </Button>
        </div>
      </div>

      {profile?.notificationsEnabled === false && (
        <div className="p-3.5 rounded-xl bg-[#F7EAD7] border border-[#E2C291] text-xs text-[#6B421B] flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <BellOff className="w-4 h-4 shrink-0" />
            Proactive drift notifications are currently paused in Settings.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="font-bold underline cursor-pointer shrink-0"
          >
            Notification Preferences
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs text-[#7D2B1D]">
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B]">
          {statusMsg}
        </div>
      )}

      {activeNudges.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShieldCheck className="w-5 h-5" />}
            title="No active spending drift alerts"
            description="Run an AI drift analysis anytime after importing new statements or transactions."
            action={
              <Button variant="primary" size="sm" onClick={handleGenerateAiNudges} disabled={generating}>
                Run Drift Check
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {activeNudges.map((nudge) => {
            const isWarning = nudge.severity === 'warning';
            const targetRoute = resolveRoute(nudge.relatedRoute, isWarning);
            const isUnread = !nudge.read;
            return (
              <Card
                key={nudge.id}
                className={
                  isWarning
                    ? `bg-[#F8EFE2] ${isUnread ? 'border-[#D5851F]' : 'border-[#E0B982]'}`
                    : `bg-[#EEF2E7] ${isUnread ? 'border-[#87A96B]' : 'border-[#B9CCA7]'}`
                }
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        isWarning ? 'bg-[#D5851F] text-[#FAF6EC]' : 'bg-[#87A96B] text-[#FAF6EC]'
                      }`}
                    >
                      {isWarning ? (
                        <AlertTriangle className="w-5 h-5" />
                      ) : (
                        <CheckCircle2 className="w-5 h-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isUnread && (
                          <span
                            className="w-2 h-2 rounded-full bg-[#D5851F] shrink-0"
                            title="Unread notification"
                          />
                        )}
                        <h3 className="text-base font-bold text-[#3B281B]">{nudge.title}</h3>
                        {nudge.deviationPercent !== 0 && (
                          <span className="text-xs font-bold text-[#B4532A] tabular-nums">
                            {nudge.deviationPercent > 0 ? `+${nudge.deviationPercent}%` : `${nudge.deviationPercent}%`}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#7D6857] mb-1.5">
                        {nudge.category} · {isUnread ? 'Unread' : 'Read'}
                      </p>
                      <p className="text-sm text-[#4A3424] leading-relaxed">{nudge.message}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => user && deleteNudge(user.uid, nudge.id)}
                    aria-label="Delete notification"
                    title="Delete notification"
                    className="p-1.5 rounded-lg text-[#7D6857] hover:bg-[#DFD5C3] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => user && markNudgeAsRead(user.uid, nudge.id, isUnread)}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {isUnread ? 'Mark Read' : 'Mark Unread'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => user && dismissNudge(user.uid, nudge.id)}
                  >
                    Dismiss
                  </Button>
                  <Button
                    variant={isWarning ? 'walnut' : 'primary'}
                    size="sm"
                    onClick={() => {
                      if (user && isUnread) {
                        markNudgeAsRead(user.uid, nudge.id, true);
                      }
                      onNavigate(targetRoute);
                    }}
                  >
                    <span>{isWarning ? 'Take Action' : 'Inspect Details'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
