import { useState } from 'react';
import { BookOpen, CheckCircle2, ShieldAlert } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { toggleLessonCompletion } from '../../lib/firestoreService';
import { formatCurrency } from '../../lib/formatters';
import { Button, Card, Modal } from '../ui/Primitives';

interface Lesson {
  id: string;
  category: 'Budgeting' | 'Saving' | 'Debt' | 'Planning';
  title: string;
  readTime: string;
  summary: string;
  guardrail: string;
  steps: string[];
}

const LESSONS: Lesson[] = [
  {
    id: 'lesson_emergency_fund',
    category: 'Saving',
    title: 'Building an Emergency Fund',
    readTime: '4 min read',
    summary: 'Learn why 3–6 months of core living expenses protect your long-term investments and goals.',
    guardrail: 'Target at least 6× your essential monthly expenses in a liquid, zero-penalty account.',
    steps: [
      'Calculate your essential monthly baseline (rent, utilities, groceries, EMIs).',
      'Automate an initial transfer on payday before discretionary spending begins.',
      'Keep emergency reserves separate from daily UPI/checking balances to prevent drift.',
    ],
  },
  {
    id: 'lesson_50_30_20',
    category: 'Budgeting',
    title: 'The 50 / 30 / 20 Cash-Flow Guardrail',
    readTime: '3 min read',
    summary: 'Balance fixed needs, flexible wants, and future wealth without rigid spreadsheet fatigue.',
    guardrail: 'Cap fixed obligations near 50% of take-home pay so savings never get squeezed.',
    steps: [
      'Keep rent, utilities, and mandatory bills at or below 50% of monthly income.',
      'Give discretionary dining, travel, and shopping a clear 30% ceiling.',
      'Route at least 20% automatically into goals, debt payoff, or index investments.',
    ],
  },
  {
    id: 'lesson_debt_avalanche',
    category: 'Debt',
    title: 'Debt Avalanche vs. Snowball Strategy',
    readTime: '5 min read',
    summary: 'Eliminate high-interest credit card and personal loan balances while keeping momentum high.',
    guardrail: 'Never carry revolving credit balances above 12% APR when idle cash earns 3–6%.',
    steps: [
      'List all liabilities by interest rate from highest APR to lowest.',
      'Pay minimums on every account, then direct every surplus unit toward the highest-APR balance.',
      'Roll freed monthly EMIs directly into the next debt or goal once cleared.',
    ],
  },
  {
    id: 'lesson_subscription_audit',
    category: 'Budgeting',
    title: 'Eliminating Silent Subscription Creep',
    readTime: '3 min read',
    summary: 'Small monthly renewals compound silently across a year. Quarterly audits reclaim lost savings.',
    guardrail: 'Pause any subscription with zero usage in the last 45–60 days.',
    steps: [
      'Review recurring charges every 90 days in Subscription Monitoring.',
      'Switch annual renewals to monthly reminders before auto-debit dates.',
      'Redirect cancelled membership cash straight into an active goal.',
    ],
  },
  {
    id: 'lesson_goal_buckets',
    category: 'Planning',
    title: 'Goal-Based Bucketing with Target Dates',
    readTime: '4 min read',
    summary: 'Tie every unit of savings to a named goal and realistic target date for stronger follow-through.',
    guardrail: 'Break large purchases into fixed monthly milestones rather than using high-cost EMI.',
    steps: [
      'Separate short-term purchases (laptop, travel) from long-term safety nets.',
      'Divide remaining target amount by months left to verify monthly feasibility.',
      'Use the What-If Simulator whenever your income or rent changes.',
    ],
  },
];

export function LearnPage() {
  const { user, profile, educationProgress, model } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [categoryFilter, setCategoryFilter] = useState<'All' | Lesson['category']>('All');
  const [activeLesson, setActiveLesson] = useState<Lesson | null>(null);

  const completedSet = new Set(
    educationProgress.filter((p) => p.completed).map((p) => p.lessonId)
  );

  const filtered = LESSONS.filter((l) => categoryFilter === 'All' || l.category === categoryFilter);
  const completedCount = LESSONS.filter((l) => completedSet.has(l.id)).length;
  const recommendedEmergencyTarget = Math.max(
    (profile?.fixedExpenses || model.monthlyExpenses || 25000) * 6,
    0
  );

  return (
    <div className="space-y-5">
      {/* Personal Guardrail Banner */}
      <Card className="bg-[#EFE7D6] border-[#D5C6AE]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#87A96B] text-[#FAF6EC] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#3B281B]">
                Your Personal Guardrail Benchmark
              </h2>
              <p className="text-xs sm:text-sm text-[#6B5342] mt-0.5">
                Based on your profile, a 6-month emergency cushion is{' '}
                <strong className="text-[#3B281B] tabular-nums">
                  {formatCurrency(recommendedEmergencyTarget, currency)}
                </strong>
                . You have completed{' '}
                <strong className="text-[#5A7B41] tabular-nums">
                  {completedCount}/{LESSONS.length}
                </strong>{' '}
                lessons.
              </p>
            </div>
          </div>
          <div className="w-full md:w-48">
            <div className="flex justify-between text-xs font-semibold text-[#5A3E2B] mb-1">
              <span>Curriculum Progress</span>
              <span className="tabular-nums">{Math.round((completedCount / LESSONS.length) * 100)}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#DFD5C3] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#87A96B]"
                style={{ width: `${Math.round((completedCount / LESSONS.length) * 100)}%` }}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Filter Tabs */}
      <div className="inline-flex flex-wrap p-1 bg-[#E5DBC9] rounded-xl gap-1">
        {(['All', 'Budgeting', 'Saving', 'Debt', 'Planning'] as const).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              categoryFilter === cat ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Lesson Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((lesson) => {
          const isDone = completedSet.has(lesson.id);
          return (
            <Card key={lesson.id} className="flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between text-xs text-[#7D6857] mb-2">
                  <span>
                    {lesson.category} · {lesson.readTime}
                  </span>
                  {isDone && (
                    <span className="inline-flex items-center gap-1 font-semibold text-[#5A7B41]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Completed
                    </span>
                  )}
                </div>
                <h3 className="text-base font-bold text-[#3B281B] mb-1.5">{lesson.title}</h3>
                <p className="text-sm text-[#6B5342] leading-relaxed mb-4">{lesson.summary}</p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2D8C6]">
                <Button variant="primary" size="sm" onClick={() => setActiveLesson(lesson)}>
                  <BookOpen className="w-3.5 h-3.5" />
                  Read Lesson →
                </Button>
                <button
                  type="button"
                  onClick={() => user && toggleLessonCompletion(user.uid, lesson.id, !isDone)}
                  className="text-xs font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
                >
                  {isDone ? 'Mark Unread' : 'Mark Complete'}
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      <Modal
        open={Boolean(activeLesson)}
        onClose={() => setActiveLesson(null)}
        title={activeLesson?.title ?? ''}
      >
        {activeLesson && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-xl bg-[#E8EFE1] border border-[#BFD2AD] text-xs font-medium text-[#3F592B]">
              <strong>ClearBalance Guardrail:</strong> {activeLesson.guardrail}
            </div>
            <p className="text-sm text-[#4A3424] leading-relaxed">{activeLesson.summary}</p>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-[#5A3E2B] mb-2">
                Practical Action Steps
              </h4>
              <ol className="list-decimal list-inside space-y-2 text-sm text-[#3B281B]">
                {activeLesson.steps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setActiveLesson(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  if (user) {
                    await toggleLessonCompletion(user.uid, activeLesson.id, true);
                  }
                  setActiveLesson(null);
                }}
              >
                Complete Lesson
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
