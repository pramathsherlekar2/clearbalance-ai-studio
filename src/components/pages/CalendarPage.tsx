import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Plus,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import {
  addCalendarEvent,
  addTransaction,
  deleteCalendarEvent,
  updateCalendarEvent,
} from '../../lib/firestoreService';
import { formatCurrency, formatShortDate, getCurrencySymbol } from '../../lib/formatters';
import {
  CalendarEvent,
  CalendarEventCategory,
  TransactionCategory,
} from '../../types/finance';
import { Button, Card, EmptyState, Modal, SummaryStatCard } from '../ui/Primitives';

interface DisplayCalendarItem {
  key: string;
  source: 'event' | 'recurring' | 'debt' | 'goal';
  eventRecord?: CalendarEvent;
  title: string;
  category: CalendarEventCategory;
  amount: number;
  date: string; // YYYY-MM-DD
  status: 'expected' | 'completed';
  completedDate?: string;
  notes?: string;
}

const CATEGORY_META: Record<
  CalendarEventCategory,
  { label: string; dot: string; pill: string; txCat: TransactionCategory; isIncome?: boolean }
> = {
  salary: { label: 'Salary', dot: '#6E8F53', pill: 'bg-[#E4EEDB] text-[#3F592B] border-[#9BB983]', txCat: 'Salary', isIncome: true },
  rent: { label: 'Rent', dot: '#5A3E2B', pill: 'bg-[#EFE6D8] text-[#5A3E2B] border-[#CBBBA0]', txCat: 'Rent & Bills' },
  emi: { label: 'Loan EMI', dot: '#B44634', pill: 'bg-[#F9E4DF] text-[#7D2B1D] border-[#D99B8C]', txCat: 'Rent & Bills' },
  credit_card: { label: 'Credit Card', dot: '#D5851F', pill: 'bg-[#F6E9D2] text-[#8E5311] border-[#E0C38E]', txCat: 'Rent & Bills' },
  subscription: { label: 'Subscription', dot: '#9E7B4F', pill: 'bg-[#F3E9DC] text-[#6B4E2E] border-[#D4BF9E]', txCat: 'Subscriptions' },
  insurance: { label: 'Insurance', dot: '#4E7A74', pill: 'bg-[#DFECE9] text-[#2B4F4A] border-[#A7C8C2]', txCat: 'Rent & Bills' },
  utility: { label: 'Utility Bill', dot: '#C48A3A', pill: 'bg-[#F7ECD8] text-[#7D5417] border-[#E0C896]', txCat: 'Rent & Bills' },
  savings: { label: 'SIP / Savings', dot: '#87A96B', pill: 'bg-[#E8EFE1] text-[#3F592B] border-[#C3D5B1]', txCat: 'Investments' },
  goal: { label: 'Goal Target', dot: '#6E8F53', pill: 'bg-[#E8EFE1] text-[#3F592B] border-[#B2CA9D]', txCat: 'Investments' },
};

function clampDayInMonth(year: number, monthIdx0: number, day: number): string {
  const maxDay = new Date(year, monthIdx0 + 1, 0).getDate();
  const clamped = Math.min(maxDay, Math.max(1, day));
  return `${year}-${String(monthIdx0 + 1).padStart(2, '0')}-${String(clamped).padStart(2, '0')}`;
}

export function CalendarPage() {
  const { user, profile, calendarEvents, recurringPayments, debts, goals } = useFinance();
  const currency = profile?.currency ?? 'INR';
  const symbol = getCurrencySymbol(currency);

  const now = new Date();
  const [cursorYear, setCursorYear] = useState(now.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(now.getMonth()); // 0-indexed
  const [viewMode, setViewMode] = useState<'monthly' | 'agenda'>('monthly');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [completeTarget, setCompleteTarget] = useState<CalendarEvent | null>(null);
  const [alsoLogTransaction, setAlsoLogTransaction] = useState(true);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CalendarEventCategory>('utility');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState(now.toISOString().slice(0, 10));
  const [recurrence, setRecurrence] = useState<CalendarEvent['recurrence']>('Monthly');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const monthKey = `${cursorYear}-${String(cursorMonth + 1).padStart(2, '0')}`;
  const monthLabel = new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Combine persisted calendarEvents + auto-projected recurring/debts/goals for the selected month
  const monthItems = useMemo<DisplayCalendarItem[]>(() => {
    const list: DisplayCalendarItem[] = [];
    const trackedRecurringIds = new Set(
      calendarEvents.map((e) => e.linkedRecurringId).filter(Boolean)
    );

    for (const ev of calendarEvents) {
      if (ev.dueDate.startsWith(monthKey)) {
        list.push({
          key: `ev_${ev.id}`,
          source: 'event',
          eventRecord: ev,
          title: ev.title,
          category: ev.category,
          amount: ev.amount,
          date: ev.dueDate,
          status: ev.status,
          completedDate: ev.completedDate,
          notes: ev.notes,
        });
      }
    }

    for (const r of recurringPayments) {
      if ((r.status !== 'Active' && r.status !== 'Fixed') || trackedRecurringIds.has(r.id)) continue;
      const dayNum = Number(r.nextDate.slice(8, 10)) || 5;
      const projectedDate = clampDayInMonth(cursorYear, cursorMonth, dayNum);
      const mappedCat: CalendarEventCategory =
        r.kind === 'income'
          ? 'salary'
          : r.kind === 'rent'
            ? 'rent'
            : r.kind === 'emi'
              ? 'emi'
              : r.kind === 'subscription'
                ? 'subscription'
                : 'utility';
      list.push({
        key: `rec_${r.id}_${monthKey}`,
        source: 'recurring',
        title: `${r.name} (Recurring)`,
        category: mappedCat,
        amount: r.amount,
        date: projectedDate,
        status: 'expected',
      });
    }

    for (const d of debts) {
      if (d.status === 'paid_off' || d.outstandingBalance <= 0) continue;
      const projectedDate = clampDayInMonth(cursorYear, cursorMonth, d.dueDay || 5);
      list.push({
        key: `debt_${d.id}_${monthKey}`,
        source: 'debt',
        title: `${d.name} EMI`,
        category: 'emi',
        amount: d.emiAmount || d.minimumPayment,
        date: projectedDate,
        status: 'expected',
      });
    }

    for (const g of goals) {
      if (g.status === 'completed') continue;
      if (g.targetDate.startsWith(monthKey)) {
        list.push({
          key: `goal_${g.id}`,
          source: 'goal',
          title: `Goal Deadline: ${g.title}`,
          category: 'goal',
          amount: Math.max(0, g.targetAmount - g.savedAmount),
          date: g.targetDate,
          status: 'expected',
        });
      }
    }

    return list.sort((a, b) => a.date.localeCompare(b.date));
  }, [calendarEvents, recurringPayments, debts, goals, monthKey, cursorYear, cursorMonth]);

  const monthStats = useMemo(() => {
    const expectedOutflows = monthItems
      .filter((i) => i.category !== 'salary' && i.status === 'expected')
      .reduce((s, i) => s + i.amount, 0);
    const completedOutflows = monthItems
      .filter((i) => i.category !== 'salary' && i.status === 'completed')
      .reduce((s, i) => s + i.amount, 0);
    const expectedIncome = monthItems
      .filter((i) => i.category === 'salary')
      .reduce((s, i) => s + i.amount, 0);
    return {
      expectedOutflows,
      completedOutflows,
      expectedIncome,
      totalCount: monthItems.length,
    };
  }, [monthItems]);

  // Monthly 7-column calendar cells
  const calendarCells = useMemo(() => {
    const firstDay = new Date(cursorYear, cursorMonth, 1).getDay(); // 0=Sun
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; isoDate?: string; items: DisplayCalendarItem[] }> = [];

    for (let i = 0; i < firstDay; i++) {
      cells.push({ day: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const isoDate = `${monthKey}-${String(d).padStart(2, '0')}`;
      cells.push({
        day: d,
        isoDate,
        items: monthItems.filter((item) => item.date === isoDate),
      });
    }
    return cells;
  }, [cursorYear, cursorMonth, monthKey, monthItems]);

  const shiftMonth = (delta: number) => {
    const d = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(d.getFullYear());
    setCursorMonth(d.getMonth());
  };

  const openAddModal = (presetDate?: string) => {
    setEditingEvent(null);
    setTitle('');
    setCategory('utility');
    setAmount('');
    setDueDate(presetDate || `${monthKey}-05`);
    setRecurrence('Monthly');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (ev: CalendarEvent) => {
    setEditingEvent(ev);
    setTitle(ev.title);
    setCategory(ev.category);
    setAmount(String(ev.amount));
    setDueDate(ev.dueDate);
    setRecurrence(ev.recurrence);
    setNotes(ev.notes);
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !title.trim()) return;
    setSaving(true);
    setNotice(null);
    try {
      const payload = {
        title: title.trim(),
        category,
        amount: Math.max(0, Number(amount) || 0),
        dueDate,
        recurrence,
        status: editingEvent?.status ?? ('expected' as const),
        completedDate: editingEvent?.completedDate ?? '',
        linkedRecurringId: editingEvent?.linkedRecurringId ?? '',
        notes: notes.trim(),
      };
      if (editingEvent) {
        await updateCalendarEvent(user.uid, editingEvent.id, payload);
        setNotice(`Updated "${payload.title}" on ${formatShortDate(payload.dueDate)}.`);
      } else {
        await addCalendarEvent(user.uid, payload);
        setNotice(`Scheduled "${payload.title}" for ${formatShortDate(payload.dueDate)}.`);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleTrackProjectedItem = async (item: DisplayCalendarItem) => {
    if (!user) return;
    await addCalendarEvent(user.uid, {
      title: item.title.replace(' (Recurring)', ''),
      category: item.category,
      amount: item.amount,
      dueDate: item.date,
      recurrence: 'Monthly',
      status: 'completed',
      completedDate: new Date().toISOString().slice(0, 10),
      linkedRecurringId: item.source === 'recurring' ? item.key.split('_')[1] ?? '' : '',
      notes: 'Marked completed from Financial Calendar',
    });
    setNotice(`Marked "${item.title}" as completed.`);
  };

  const handleConfirmComplete = async () => {
    if (!user || !completeTarget) return;
    setSaving(true);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      await updateCalendarEvent(user.uid, completeTarget.id, {
        status: 'completed',
        completedDate: todayIso,
      });
      if (alsoLogTransaction && completeTarget.amount > 0) {
        const meta = CATEGORY_META[completeTarget.category];
        await addTransaction(user.uid, {
          merchant: completeTarget.title,
          amount: completeTarget.amount,
          type: meta.isIncome ? 'income' : 'expense',
          category: meta.txCat,
          date: todayIso,
          confidence: 100,
          source: 'manual',
          notes: 'Logged from Smart Financial Calendar completion',
          isRecurring: completeTarget.recurrence !== 'once',
        });
      }
      setNotice(`Completed "${completeTarget.title}"${alsoLogTransaction ? ' and recorded in ledger' : ''}.`);
      setCompleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!user) return;
    await deleteCalendarEvent(user.uid, id);
    setNotice('Calendar event deleted.');
  };

  const todayIso = now.toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-[#6E8F53]" />
              <h2 className="text-lg font-bold text-[#3B281B]">Smart Financial Calendar</h2>
            </div>
            <p className="text-xs text-[#6B5342] mt-1">
              Unifies your scheduled events, active recurring bills/subscriptions, Debt EMIs, and goal milestones — distinguishing Expected vs Completed cash flows.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#EDE5D6] rounded-xl p-1 border border-[#D4C7B1]">
              <button
                type="button"
                onClick={() => setViewMode('monthly')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  viewMode === 'monthly' ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
                }`}
              >
                Monthly Grid
              </button>
              <button
                type="button"
                onClick={() => setViewMode('agenda')}
                className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                  viewMode === 'agenda' ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
                }`}
              >
                Agenda List
              </button>
            </div>
            <Button variant="walnut" size="sm" onClick={() => openAddModal()}>
              <Plus className="w-3.5 h-3.5" />
              Schedule Event
            </Button>
          </div>
        </div>

        {/* Month Navigation + Legend */}
        <div className="mt-4 pt-4 border-t border-[#E2D8C6] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(-1)}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <span className="text-sm font-bold text-[#3B281B] min-w-[140px] text-center">
              {monthLabel}
            </span>
            <Button variant="secondary" size="sm" onClick={() => shiftMonth(1)}>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5A3E2B]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#D5851F]" /> Expected / Scheduled
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8F53]" /> Completed
            </span>
          </div>
        </div>

        {notice && (
          <div className="mt-3 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </Card>

      {/* Month Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <SummaryStatCard
          title="Expected Outflows"
          value={formatCurrency(monthStats.expectedOutflows, currency)}
          subtitle="Remaining scheduled bills & EMIs"
          subtitleTone="warning"
          iconBg="#D5851F"
          accent="amber"
          icon={<Clock className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Completed This Month"
          value={formatCurrency(monthStats.completedOutflows, currency)}
          subtitle="Marked paid / settled"
          subtitleTone="positive"
          iconBg="#87A96B"
          accent="sage"
          icon={<CheckCircle2 className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Expected Inflows"
          value={formatCurrency(monthStats.expectedIncome, currency)}
          subtitle="Scheduled salary & credits"
          subtitleTone="positive"
          iconBg="#6E8F53"
          accent="sage"
          icon={<CalendarIcon className="w-5 h-5" />}
        />
        <SummaryStatCard
          title="Scheduled Commitments"
          value={String(monthStats.totalCount)}
          subtitle={`Events across ${monthLabel}`}
          subtitleTone="neutral"
          iconBg="#5A3E2B"
          accent="sage"
          icon={<CalendarIcon className="w-5 h-5" />}
        />
      </div>

      {viewMode === 'monthly' ? (
        <Card padding="p-3 sm:p-5">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold text-[#6B5342] pb-2">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) =>
              cell.day === null ? (
                <div key={`empty-${idx}`} className="min-h-[86px] rounded-xl bg-[#F4EFE4]/50" />
              ) : (
                <div
                  key={cell.isoDate}
                  className={`min-h-[96px] rounded-xl p-1.5 border flex flex-col gap-1 transition-colors ${
                    cell.isoDate === todayIso
                      ? 'bg-[#E8EFE1]/70 border-[#87A96B]'
                      : 'bg-[#F3EDE0] border-[#DFD5C3]'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        cell.isoDate === todayIso ? 'text-[#3F592B]' : 'text-[#5A3E2B]'
                      }`}
                    >
                      {cell.day}
                    </span>
                    <button
                      type="button"
                      onClick={() => openAddModal(cell.isoDate)}
                      title="Add event on this date"
                      className="text-[#8A7563] hover:text-[#3B281B] text-xs font-bold px-1 cursor-pointer"
                    >
                      +
                    </button>
                  </div>

                  <div className="space-y-1 overflow-y-auto max-h-[78px]">
                    {cell.items.map((item) => {
                      const meta = CATEGORY_META[item.category];
                      const isDone = item.status === 'completed';
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            if (item.eventRecord) {
                              openEditModal(item.eventRecord);
                            }
                          }}
                          className={`w-full text-left px-1.5 py-0.5 rounded border text-[10px] font-semibold truncate flex items-center gap-1 ${
                            isDone
                              ? 'bg-[#E4EEDB] text-[#3F592B] border-[#9BB983] line-through opacity-85'
                              : meta.pill
                          } ${item.eventRecord ? 'cursor-pointer' : 'cursor-default'}`}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: isDone ? '#6E8F53' : meta.dot }}
                          />
                          <span className="truncate">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )
            )}
          </div>
        </Card>
      ) : null}

      {/* Agenda / Action List (always visible below Monthly Grid or in Agenda mode) */}
      <Card>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-bold text-[#3B281B]">
            {monthLabel} Schedule & Actions
          </h3>
          <span className="text-xs text-[#6B5342]">{monthItems.length} item(s)</span>
        </div>

        {monthItems.length === 0 ? (
          <EmptyState
            icon={<CalendarIcon className="w-6 h-6" />}
            title={`No commitments scheduled in ${monthLabel}`}
            description="Schedule bills, salary credits, insurance renewals, or SIP dates to stay ahead of upcoming cash outflows."
            action={
              <Button variant="walnut" size="sm" onClick={() => openAddModal()}>
                <Plus className="w-3.5 h-3.5" />
                Schedule First Event
              </Button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {monthItems.map((item) => {
              const meta = CATEGORY_META[item.category];
              const isDone = item.status === 'completed';
              return (
                <div
                  key={item.key}
                  className="p-3.5 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="w-3 h-3 rounded-full mt-1 shrink-0"
                      style={{ backgroundColor: isDone ? '#6E8F53' : meta.dot }}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#3B281B]">{item.title}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${meta.pill}`}>
                          {meta.label}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            isDone
                              ? 'bg-[#E4EEDB] text-[#3F592B]'
                              : 'bg-[#F6E9D2] text-[#8E5311]'
                          }`}
                        >
                          {isDone ? `Completed ${formatShortDate(item.completedDate || item.date)}` : 'Expected'}
                        </span>
                      </div>
                      <p className="text-xs text-[#6B5342] mt-0.5">
                        Due: {formatShortDate(item.date)}
                        {item.source !== 'event' ? ` · Auto-synced from ${item.source}` : ''}
                        {item.notes ? ` · ${item.notes}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-[#3B281B] tabular-nums mr-2">
                      {meta.isIncome ? '+' : ''}
                      {formatCurrency(item.amount, currency)}
                    </span>

                    {item.eventRecord ? (
                      <>
                        {!isDone && (
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => {
                              setCompleteTarget(item.eventRecord!);
                              setAlsoLogTransaction(true);
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Complete
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(item.eventRecord!)}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteEvent(item.eventRecord!.id)}
                          className="text-[#9E3828] hover:bg-[#F9E4DF]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </>
                    ) : (
                      item.source === 'recurring' && (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleTrackProjectedItem(item)}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8F53]" />
                          Mark Paid
                        </Button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Add / Edit Event Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingEvent ? `Reschedule / Edit Event` : 'Schedule Financial Event'}
      >
        <form onSubmit={handleSaveEvent} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Event Title</label>
            <input
              type="text"
              required
              placeholder="e.g., Health Insurance Premium, House Rent"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CalendarEventCategory)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              >
                {(Object.keys(CATEGORY_META) as CalendarEventCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">
                Amount ({symbol})
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Due Date</label>
              <input
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Recurrence</label>
              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as CalendarEvent['recurrence'])}
                className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
              >
                <option value="once">One-time</option>
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Yearly">Yearly</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#5A3E2B] mb-1">Notes</label>
            <input
              type="text"
              placeholder="Optional reminder note"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="walnut" disabled={saving}>
              {saving ? 'Saving...' : editingEvent ? 'Save Changes' : 'Schedule Event'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Complete Event Modal */}
      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Mark Event Completed"
      >
        {completeTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[#3B281B]">
              Confirm completion of <strong>{completeTarget.title}</strong> (
              {formatCurrency(completeTarget.amount, currency)}).
            </p>
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] text-xs text-[#3B281B] cursor-pointer">
              <input
                type="checkbox"
                checked={alsoLogTransaction}
                onChange={(e) => setAlsoLogTransaction(e.target.checked)}
                className="accent-[#6E8F53] w-4 h-4"
              />
              <span>Also record this item as a transaction in my personal ledger today</span>
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setCompleteTarget(null)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={handleConfirmComplete} disabled={saving}>
                {saving ? 'Updating...' : 'Mark Completed'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
