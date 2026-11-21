import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  DatabaseZap,
  FileSpreadsheet,
  Home,
  LogOut,
  Menu,
  PiggyBank,
  Repeat,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sprout,
  Target,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { formatCurrency, getGreetingPrefix } from '../../lib/formatters';
import {
  deleteNudge,
  importSampleFinancialDataset,
  markAllNudgesAsRead,
  markNudgeAsRead,
} from '../../lib/firestoreService';
import { AppRoute } from '../../types/finance';
import { Logo } from '../ui/Logo';

interface AppShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  children: React.ReactNode;
}

const ROUTE_TITLES: Record<AppRoute, { title: string; subtitle: string }> = {
  dashboard: {
    title: '',
    subtitle: "Here's your financial snapshot",
  },
  transactions: {
    title: 'Transactions & Auto-Categorization',
    subtitle: 'Search, filter, and inspect confidence across every transaction.',
  },
  'category-learning': {
    title: 'Category Correction & Learning Loop',
    subtitle: 'Teach ClearBalance your merchant preferences once and apply them automatically.',
  },
  budgets: {
    title: 'Smart Budget Planner',
    subtitle: 'Set monthly overall & category budgets, track real-time spending progress, alerts, and history.',
  },
  reconciliation: {
    title: 'Statement Reconciliation',
    subtitle: 'Compare bank statements against your ClearBalance ledger to catch missing, duplicate, or mismatched rows.',
  },
  recurring: {
    title: 'Recurring Payments',
    subtitle: 'Track rent, bills, EMIs, and recurring commitments with price-change detection.',
  },
  subscriptions: {
    title: 'Subscription Monitoring',
    subtitle: 'Spot unused memberships, upcoming renewals, and subscription price hikes.',
  },
  calendar: {
    title: 'Smart Financial Calendar',
    subtitle: 'Schedule bills, salary dates, EMIs, and goals with expected vs completed tracking.',
  },
  profile: {
    title: 'Financial Profile',
    subtitle: 'Maintain your persistent income, fixed obligations, emergency buffer, and liabilities.',
  },
  goals: {
    title: 'Goal Planner',
    subtitle: 'Track savings milestones, monthly contribution pace, and projected target dates.',
  },
  'debt-planner': {
    title: 'Debt Freedom Planner',
    subtitle: 'Compare Snowball vs Avalanche payoff schedules, simulate extra payments, and track balances.',
  },
  'irregular-income': {
    title: 'Irregular Income & Volatility',
    subtitle: 'Analyze monthly income dispersion, set a safe baseline budget, and size a volatile-earner reserve.',
  },
  'what-if': {
    title: 'What-If Simulator',
    subtitle: 'Test natural-language spending or income adjustments and compare saved scenarios.',
  },
  'life-event': {
    title: 'Life-Event Simulator',
    subtitle: 'Stress-test your emergency runway against job transitions, rent hikes, or medical shocks.',
  },
  anomalies: {
    title: 'Financial Anomaly Detection',
    subtitle: 'Surface unusual charges, potential duplicate debits, and category spikes with clear review controls.',
  },
  'scam-safety': {
    title: 'Scam & Phishing Safety',
    subtitle: 'Inspect suspicious SMS, payment prompts, and URLs lexically without ever opening external links.',
  },
  'data-confidence': {
    title: 'Data Confidence & Accuracy Centre',
    subtitle: 'Inspect import audit logs, ledger gaps, uncategorized entries, and completeness hygiene.',
  },
  household: {
    title: 'Shared Household Finance',
    subtitle: 'Consent-based shared expenses, split settlement, and joint goals with strict individual privacy.',
  },
  reports: {
    title: 'Monthly Reports',
    subtitle: 'Comprehensive period analysis, budget variance, goal progress, and exportable statements.',
  },
  learn: {
    title: 'Financial Education',
    subtitle: 'Practical financial guardrails, emergency fund playbooks, and debt-reduction guides.',
  },
  'financial-twin': {
    title: 'Living Financial Twin',
    subtitle: 'Your continuously adapting financial model, snapshots, and behavioral health timeline.',
  },
  nudges: {
    title: 'Spending Nudges',
    subtitle: 'Proactive category drift alerts, budget guardrails, and savings opportunities.',
  },
  settings: {
    title: 'Settings & Workspace',
    subtitle: 'Manage display preferences, currency, alerts, and workspace tools.',
  },
};

const VALID_ROUTES: AppRoute[] = Object.keys(ROUTE_TITLES) as AppRoute[];

const SIDEBAR_ITEMS: Array<{ route: AppRoute; label: string; icon: React.ReactNode }> = [
  { route: 'dashboard', label: 'Overview', icon: <Home className="w-4 h-4 shrink-0" /> },
  { route: 'transactions', label: 'Transactions', icon: <CreditCard className="w-4 h-4 shrink-0" /> },
  { route: 'budgets', label: 'Smart Budget Planner', icon: <PiggyBank className="w-4 h-4 shrink-0" /> },
  { route: 'reconciliation', label: 'Reconciliation', icon: <Scale className="w-4 h-4 shrink-0" /> },
  { route: 'recurring', label: 'Recurring Payments', icon: <Repeat className="w-4 h-4 shrink-0" /> },
  { route: 'subscriptions', label: 'Subscriptions', icon: <CalendarClock className="w-4 h-4 shrink-0" /> },
  { route: 'calendar', label: 'Smart Calendar', icon: <CalendarDays className="w-4 h-4 shrink-0" /> },
  { route: 'profile', label: 'Financial Profile', icon: <UserCheck className="w-4 h-4 shrink-0" /> },
  { route: 'goals', label: 'Goals', icon: <Target className="w-4 h-4 shrink-0" /> },
  { route: 'debt-planner', label: 'Debt Planner', icon: <Scale className="w-4 h-4 shrink-0" /> },
  { route: 'irregular-income', label: 'Irregular Income', icon: <TrendingUp className="w-4 h-4 shrink-0" /> },
  { route: 'what-if', label: 'What-If Simulator', icon: <SlidersHorizontal className="w-4 h-4 shrink-0" /> },
  { route: 'life-event', label: 'Life-Event Simulator', icon: <Activity className="w-4 h-4 shrink-0" /> },
  { route: 'anomalies', label: 'Anomaly Detection', icon: <ShieldAlert className="w-4 h-4 shrink-0" /> },
  { route: 'scam-safety', label: 'Scam Safety', icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
  { route: 'nudges', label: 'Spending Nudges', icon: <Bell className="w-4 h-4 shrink-0" /> },
  { route: 'data-confidence', label: 'Data Confidence', icon: <DatabaseZap className="w-4 h-4 shrink-0" /> },
  { route: 'household', label: 'Shared Household', icon: <Users className="w-4 h-4 shrink-0" /> },
  { route: 'financial-twin', label: 'Living Financial Twin', icon: <Sprout className="w-4 h-4 shrink-0" /> },
  { route: 'reports', label: 'Monthly Reports', icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
  { route: 'learn', label: 'Financial Education', icon: <BookOpen className="w-4 h-4 shrink-0" /> },
];

export function AppShell({ activeRoute, onNavigate, children }: AppShellProps) {
  const {
    user,
    profile,
    transactions,
    goals,
    recurringPayments,
    nudges,
    anomalies,
    model,
    logout,
  } = useFinance();
  const currency = profile?.currency ?? 'INR';

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [importingSample, setImportingSample] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const firstName = (profile?.displayName || user?.displayName || 'Member').split(' ')[0];
  const activeNudges = nudges.filter((n) => !n.dismissed);
  const unreadNudges = activeNudges.filter((n) => !n.read);
  const pendingAnomalies = anomalies.filter((a) => a.status === 'pending');
  const unreadCount = unreadNudges.length + pendingAnomalies.length;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotificationsOpen(false);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchedRoutes = SIDEBAR_ITEMS.concat({
      route: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
    }).filter((item) => !q || item.label.toLowerCase().includes(q));

    const matchedTxs = q
      ? transactions
          .filter(
            (t) =>
              t.merchant.toLowerCase().includes(q) ||
              t.category.toLowerCase().includes(q)
          )
          .slice(0, 5)
      : [];

    const matchedGoals = q
      ? goals.filter((g) => g.title.toLowerCase().includes(q)).slice(0, 3)
      : [];

    const matchedRec = q
      ? recurringPayments
          .filter((r) => r.kind !== 'income' && r.name.toLowerCase().includes(q))
          .slice(0, 3)
      : [];

    return { matchedRoutes, matchedTxs, matchedGoals, matchedRec };
  }, [searchQuery, transactions, goals, recurringPayments]);

  const handleNav = (route: AppRoute) => {
    onNavigate(route);
    setMobileMenuOpen(false);
    setAccountMenuOpen(false);
    setNotificationsOpen(false);
    setSearchOpen(false);
  };

  const handleLoadSample = async () => {
    if (!user || importingSample) return;
    setImportingSample(true);
    try {
      await importSampleFinancialDataset(user.uid);
      setAccountMenuOpen(false);
    } finally {
      setImportingSample(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setLogoutError(null);
    setSigningOut(true);
    try {
      await logout();
      setAccountMenuOpen(false);
      setNotificationsOpen(false);
      setMobileMenuOpen(false);
    } catch (err) {
      setLogoutError(
        err instanceof Error ? err.message : 'Unable to sign out right now. Please try again.'
      );
    } finally {
      setSigningOut(false);
    }
  };

  const navItemClass = (isActive: boolean) =>
    `w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
      isActive
        ? 'bg-[#87A96B] text-[#FAF6EC] shadow-sm font-semibold'
        : 'text-[#EDE5D6]/90 hover:bg-[#6B4B35] hover:text-[#FAF6EC]'
    }`;

  const isTransactionsFamily = activeRoute === 'transactions' || activeRoute === 'category-learning';

  const sidebarContent = (
    <div className="flex flex-col h-full bg-gradient-to-b from-[#543826] via-[#5A3E2B] to-[#472E1E] text-[#FAF6EC] select-none">
      <div className="px-4 pt-4 pb-2">
        <Logo variant="sidebar" />
        <p className="text-[10.5px] text-[#EDE5D6]/75 text-center mt-2 leading-tight font-medium">
          Understand Your Money. Grow Your Future.
        </p>
      </div>

      <nav className="flex-1 px-3 py-1.5 space-y-0.5 overflow-y-auto">
        {SIDEBAR_ITEMS.map((item) => {
          const isActive =
            item.route === 'transactions'
              ? isTransactionsFamily
              : activeRoute === item.route;
          return (
            <button
              key={item.route}
              type="button"
              onClick={() => handleNav(item.route)}
              className={navItemClass(isActive)}
            >
              {item.icon}
              <span className="flex-1 text-left truncate">{item.label}</span>
              {item.route === 'nudges' && unreadNudges.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#D5851F] text-[#FAF6EC] text-[10px] font-bold tabular-nums">
                  {unreadNudges.length}
                </span>
              )}
              {item.route === 'anomalies' && pendingAnomalies.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#B44634] text-[#FAF6EC] text-[10px] font-bold tabular-nums">
                  {pendingAnomalies.length}
                </span>
              )}
            </button>
          );
        })}

        <div className="my-2 border-t border-[#71513A]" />

        <button
          type="button"
          onClick={() => handleNav('settings')}
          className={navItemClass(activeRoute === 'settings')}
        >
          <Settings className="w-4 h-4 shrink-0" />
          <span className="truncate">Settings</span>
        </button>
      </nav>

      {/* Bottom Financial Twin Live Status Card with subtle sprouting leaf silhouette */}
      <div className="relative p-3 border-t border-[#71513A] overflow-hidden">
        <svg
          viewBox="0 0 90 60"
          className="pointer-events-none absolute -left-2 -top-1 w-20 h-14 opacity-35"
          aria-hidden="true"
        >
          <path d="M22 55 C24 38 30 26 38 14" stroke="#99B87D" strokeWidth="2.5" strokeLinecap="round" fill="none" />
          <path d="M27 36 C16 32 10 21 16 14 C25 16 30 26 27 36Z" fill="#87A96B" />
          <path d="M32 25 C44 23 52 14 48 6 C38 7 32 15 32 25Z" fill="#6E8F53" />
        </svg>
        <button
          type="button"
          onClick={() => handleNav('financial-twin')}
          className="relative z-10 w-full text-left p-3 rounded-xl bg-[#432B1B]/95 hover:bg-[#3A2416] border border-[#6F4F39] transition-colors cursor-pointer shadow-inner"
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-semibold text-[#FAF6EC]">Your Financial Twin</span>
            <span className="px-2 py-0.5 rounded-md bg-[#6E8F53] text-[#FAF6EC] text-[10px] font-bold">
              Active
            </span>
          </div>
          <p className="text-[11px] text-[#DFD5C3]/90 tabular-nums">
            Health {model.healthScore}/100 · {transactions.length} records synced
          </p>
        </button>
      </div>
    </div>
  );

  const headerMeta = ROUTE_TITLES[activeRoute];
  const headerHeading =
    activeRoute === 'dashboard'
      ? `${getGreetingPrefix()}, ${firstName}`
      : headerMeta.title;
  const headerSubtitle =
    activeRoute === 'dashboard'
      ? `Here's your financial snapshot for ${model.activeMonthLabel}.`
      : headerMeta.subtitle;

  const resolveNudgeRoute = (route?: string, isWarning?: boolean): AppRoute => {
    if (route && VALID_ROUTES.includes(route as AppRoute)) return route as AppRoute;
    return isWarning ? 'what-if' : 'transactions';
  };

  return (
    <div className="min-h-screen bg-[#F7F3EA] text-[#3B281B] flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[250px] shrink-0 sticky top-0 h-screen shadow-md z-30">
        {sidebarContent}
      </aside>

      {/* Mobile/Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#2D1E14]/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-[264px] max-w-[82vw] h-full shadow-2xl z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-3 right-3 p-1.5 rounded-lg bg-[#6B4B35] text-[#FAF6EC]"
            >
              <X className="w-4 h-4" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="relative z-30 overflow-visible px-4 sm:px-7 pt-5 pb-4 flex items-center justify-between gap-4 border-b border-[#E5DCCB]/85 bg-gradient-to-r from-[#F9F5EC] via-[#F4EBD7] to-[#EBE6D1]">
          {/* Serene Morning Hills & Botanical Horizon Backdrop clipped inside its own layer so header popovers are never clipped */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <svg
              viewBox="0 0 1200 120"
              preserveAspectRatio="none"
              className="w-full h-full opacity-70"
            >
              <circle cx="675" cy="48" r="34" fill="#F2CB88" fillOpacity="0.45" />
              <circle cx="675" cy="48" r="56" fill="#F2CB88" fillOpacity="0.18" />
              <path d="M360,120 C520,82 700,88 860,120 Z" fill="#E3DAC2" fillOpacity="0.5" />
              <path d="M560,120 C760,64 980,74 1200,45 L1200,120 Z" fill="#D5DEC4" fillOpacity="0.48" />
              <path d="M840,120 C990,82 1100,90 1200,72 L1200,120 Z" fill="#C2CFAF" fillOpacity="0.45" />
              {/* Tiny architectural silhouette & birds */}
              <path d="M1115 72 L1145 72 L1140 60 L1120 60 Z M1112 60 L1130 48 L1148 60 Z M1121 72 L1121 88 M1129 72 L1129 88 M1139 72 L1139 88" stroke="#9F8B72" strokeOpacity="0.45" strokeWidth="1.5" fill="none" />
              <path d="M720 26 Q724 22 728 26 Q732 22 736 26" stroke="#8C775E" strokeOpacity="0.45" strokeWidth="1.3" fill="none" />
              <path d="M742 36 Q745 33 748 36 Q751 33 754 36" stroke="#8C775E" strokeOpacity="0.4" strokeWidth="1.2" fill="none" />
            </svg>
          </div>

          <div className="relative z-10 flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl bg-[#EDE5D6] border border-[#D7CBB6] text-[#5A3E2B] shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-serif text-xl sm:text-[26px] font-semibold text-[#3B281B] tracking-tight truncate">
                {headerHeading}
                {activeRoute === 'dashboard' && (
                  <span className="ml-2 inline-block" aria-hidden="true">
                    👋
                  </span>
                )}
              </h1>
              <p className="text-xs sm:text-sm text-[#6B5342] truncate mt-0.5">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="relative z-20 flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search transactions, goals, and tools"
              className="hidden md:flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#FAF6EC]/95 border border-[#D8CCB7] text-xs text-[#7D6857] hover:border-[#87A96B] transition-colors cursor-pointer shadow-xs"
            >
              <Search className="w-3.5 h-3.5 text-[#5A3E2B]" />
              <span>Search transactions, goals, insights...</span>
              <kbd className="px-1.5 py-0.5 rounded bg-[#EDE5D6] border border-[#D4C7B1] text-[10px] font-mono text-[#5A3E2B]">
                Ctrl + K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Open search"
              className="md:hidden p-2.5 rounded-xl bg-[#F3ECE0] border border-[#DDD3C0] text-[#5A3E2B] hover:bg-[#EAE0CE] cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>

            {/* Interactive Notification Bell + Popover */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotificationsOpen((o) => !o);
                  setAccountMenuOpen(false);
                }}
                aria-label="Notifications panel"
                className="relative p-2.5 rounded-xl bg-[#FAF6EC]/95 border border-[#DDD3C0] text-[#5A3E2B] hover:bg-[#EAE0CE] transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#D5851F] text-[#FAF6EC] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setNotificationsOpen(false)}
                  />
                  <div className="fixed right-3 top-[72px] sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[340px] sm:w-[390px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5.5rem)] flex flex-col bg-[#FAF6EC] border border-[#D8CCB7] rounded-2xl shadow-2xl z-50 overflow-hidden">
                    <div className="px-4 py-3 border-b border-[#E5DCCB] bg-[#EDE5D6]/70 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#3B281B]">
                          Notifications {unreadCount > 0 ? `(${unreadCount} active)` : ''}
                        </p>
                        <p className="text-[11px] text-[#6B5342]">
                          Spending drift nudges & pending anomaly checks
                        </p>
                      </div>
                      {unreadNudges.length > 0 && user && (
                        <button
                          type="button"
                          onClick={() =>
                            markAllNudgesAsRead(
                              user.uid,
                              unreadNudges.map((n) => n.id)
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A7B41] hover:underline cursor-pointer"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          Mark read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-[#E5DCCB]">
                      {pendingAnomalies.slice(0, 3).map((anom) => (
                        <button
                          key={anom.id}
                          type="button"
                          onClick={() => handleNav('anomalies')}
                          className="w-full text-left p-3.5 bg-[#FDF2EF] hover:bg-[#FAE7E2] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-1.5">
                            <ShieldAlert className="w-3.5 h-3.5 text-[#B44634] shrink-0" />
                            <span className="text-xs font-bold text-[#3B281B]">{anom.title}</span>
                          </div>
                          <p className="text-[11px] text-[#6B5342] mt-1 line-clamp-2">{anom.reason}</p>
                        </button>
                      ))}

                      {activeNudges.length === 0 && pendingAnomalies.length === 0 ? (
                        <div className="p-6 text-center space-y-2">
                          <CheckCircle2 className="w-7 h-7 text-[#87A96B] mx-auto" />
                          <p className="text-xs font-semibold text-[#3B281B]">
                            All caught up
                          </p>
                          <p className="text-[11px] text-[#6B5342]">
                            No unread spending alerts, anomalies, or renewal warnings right now.
                          </p>
                        </div>
                      ) : (
                        activeNudges.slice(0, 6).map((n) => {
                          const isWarning = n.severity === 'warning';
                          const isUnread = !n.read;
                          const targetRoute = resolveNudgeRoute(n.relatedRoute, isWarning);
                          return (
                            <div
                              key={n.id}
                              className={`p-3.5 transition-colors ${
                                isUnread ? 'bg-[#F3EDE0]' : 'bg-[#FAF6EC]'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (user && isUnread) {
                                      markNudgeAsRead(user.uid, n.id, true);
                                    }
                                    handleNav(targetRoute);
                                  }}
                                  className="text-left flex-1 cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5">
                                    {isUnread && (
                                      <span className="w-1.5 h-1.5 rounded-sm bg-[#D5851F] shrink-0" />
                                    )}
                                    {isWarning ? (
                                      <AlertTriangle className="w-3.5 h-3.5 text-[#D5851F] shrink-0" />
                                    ) : (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#6E8F53] shrink-0" />
                                    )}
                                    <span className="text-xs font-bold text-[#3B281B]">
                                      {n.title}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[#6B5342] mt-1 line-clamp-2">
                                    {n.message}
                                  </p>
                                </button>

                                <div className="flex items-center gap-1 shrink-0">
                                  {isUnread && user && (
                                    <button
                                      type="button"
                                      onClick={() => markNudgeAsRead(user.uid, n.id, true)}
                                      title="Mark as read"
                                      aria-label="Mark as read"
                                      className="p-1 rounded-lg text-[#5A7B41] hover:bg-[#E4EEDB] cursor-pointer"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {user && (
                                    <button
                                      type="button"
                                      onClick={() => deleteNudge(user.uid, n.id)}
                                      title="Delete notification"
                                      aria-label="Delete notification"
                                      className="p-1 rounded-lg text-[#8C5B4D] hover:bg-[#F7E3DE] cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div className="px-4 py-2.5 border-t border-[#E5DCCB] bg-[#EDE5D6]/50 flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => handleNav('nudges')}
                        className="font-semibold text-[#5A3E2B] hover:underline cursor-pointer"
                      >
                        Open All Nudges →
                      </button>
                      <button
                        type="button"
                        onClick={() => handleNav('anomalies')}
                        className="text-[#B44634] font-semibold hover:underline cursor-pointer"
                      >
                        Anomalies ({pendingAnomalies.length})
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* User Account Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                aria-label="Open profile and account menu"
                onClick={() => {
                  setLogoutError(null);
                  setAccountMenuOpen((o) => !o);
                  setNotificationsOpen(false);
                }}
                className="flex items-center gap-2 pl-1.5 pr-2.5 py-1.5 rounded-xl bg-[#FAF6EC]/95 border border-[#DDD3C0] hover:bg-[#EAE0CE] transition-colors cursor-pointer"
              >
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={firstName}
                    referrerPolicy="no-referrer"
                    className="w-7 h-7 rounded-full object-cover border border-[#C9B99F]"
                  />
                ) : (
                  <div className="w-7 h-7 rounded-full bg-[#5A3E2B] text-[#FAF6EC] text-xs font-bold flex items-center justify-center">
                    {firstName.charAt(0).toUpperCase()}
                  </div>
                )}
                <span className="hidden sm:inline text-sm font-medium text-[#3B281B] max-w-[110px] truncate">
                  {firstName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#6B5342]" />
              </button>

              {accountMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setAccountMenuOpen(false)}
                  />
                  <div
                    role="menu"
                    aria-label="Profile menu"
                    className="fixed right-3 top-[72px] sm:absolute sm:right-0 sm:top-full sm:mt-2 w-[272px] max-w-[calc(100vw-1.5rem)] max-h-[calc(100dvh-5.5rem)] sm:max-h-[min(78vh,460px)] flex flex-col bg-[#FAF6EC] border border-[#D8CCB7] rounded-2xl shadow-2xl z-50 overflow-hidden"
                  >
                    {/* User Identity Header */}
                    <div className="shrink-0 px-4 py-3 border-b border-[#E5DCCB] bg-[#F5EFE3]/60">
                      <p className="text-sm font-semibold text-[#3B281B] truncate">
                        {profile?.displayName || firstName}
                      </p>
                      <p className="text-xs text-[#7D6857] truncate">{user?.email}</p>
                    </div>

                    {/* Scrollable Menu Items Container */}
                    <div className="flex-1 min-h-0 overflow-y-auto py-1.5">
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('profile')}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#3B281B] hover:bg-[#EFE7D8] text-left cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4 text-[#5A3E2B] shrink-0" />
                        <span>Profile</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('settings')}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#3B281B] hover:bg-[#EFE7D8] text-left cursor-pointer"
                      >
                        <Settings className="w-4 h-4 text-[#5A3E2B] shrink-0" />
                        <span>Account Settings</span>
                      </button>

                      <div className="my-1.5 border-t border-[#E5DCCB]" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('budgets')}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#3B281B] hover:bg-[#EFE7D8] text-left cursor-pointer"
                      >
                        <PiggyBank className="w-4 h-4 text-[#6E8F53] shrink-0" />
                        <span>Smart Budget Planner</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('financial-twin')}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#3B281B] hover:bg-[#EFE7D8] text-left cursor-pointer"
                      >
                        <Sprout className="w-4 h-4 text-[#6E8F53] shrink-0" />
                        <span>Living Financial Twin</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('data-confidence')}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-[#3B281B] hover:bg-[#EFE7D8] text-left cursor-pointer"
                      >
                        <DatabaseZap className="w-4 h-4 text-[#D5851F] shrink-0" />
                        <span>Data Confidence Centre</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleLoadSample}
                        disabled={importingSample}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-xs font-medium text-[#5A7B41] hover:bg-[#EFE7D8] text-left cursor-pointer disabled:opacity-60"
                      >
                        <Sprout className="w-3.5 h-3.5 shrink-0" />
                        <span>{importingSample ? 'Importing sample...' : 'Import Sample Test Dataset'}</span>
                      </button>
                    </div>

                    {/* Pinned Sign Out Footer — always visible and accessible within viewport */}
                    <div className="shrink-0 border-t border-[#E5DCCB] bg-[#F5EFE3]/85 p-1.5">
                      {logoutError && (
                        <p className="px-2.5 py-1.5 mb-1 rounded-lg bg-[#F9E4DF] border border-[#D99B8C] text-[11px] font-medium text-[#7D2B1D]">
                          {logoutError}
                        </p>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleSignOut}
                        disabled={signingOut}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm font-semibold text-[#A33D2C] hover:bg-[#F7E6E2] text-left cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <LogOut className="w-4 h-4 shrink-0" />
                        <span>{signingOut ? 'Signing out...' : 'Sign Out'}</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Sub-tabs inside feature clusters */}
        {isTransactionsFamily && (
          <div className="px-4 sm:px-7 pt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeRoute === 'transactions'
                  ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                  : 'bg-[#EDE5D6] text-[#5A3E2B] hover:bg-[#E2D6C2]'
              }`}
            >
              Automatic Categorization
            </button>
            <button
              type="button"
              onClick={() => onNavigate('category-learning')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeRoute === 'category-learning'
                  ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                  : 'bg-[#EDE5D6] text-[#5A3E2B] hover:bg-[#E2D6C2]'
              }`}
            >
              Category Correction & Learning Loop
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-7 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Global Search Modal (Ctrl + K) */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-16 px-4">
          <div className="fixed inset-0 bg-[#2D1E14]/50" onClick={() => setSearchOpen(false)} />
          <div className="relative w-full max-w-xl bg-[#FAF6EC] border border-[#D8CCB7] rounded-2xl shadow-2xl overflow-hidden z-10">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[#E5DCCB]">
              <Search className="w-4 h-4 text-[#5A3E2B]" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to a tool, transaction, goal, or recurring bill..."
                className="flex-1 bg-transparent text-sm text-[#3B281B] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs text-[#7D6857] hover:text-[#3B281B] cursor-pointer"
              >
                ESC
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-3 space-y-4">
              {searchResults.matchedTxs.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6857] px-2 mb-1">
                    Matching Transactions
                  </p>
                  {searchResults.matchedTxs.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => handleNav('transactions')}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#EDE5D6] text-xs cursor-pointer"
                    >
                      <span className="font-semibold text-[#3B281B]">
                        {tx.merchant} <span className="text-[#7D6857]">· {tx.category}</span>
                      </span>
                      <span className="font-bold tabular-nums text-[#5A3E2B]">
                        {formatCurrency(tx.amount, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.matchedGoals.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6857] px-2 mb-1">
                    Goals
                  </p>
                  {searchResults.matchedGoals.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleNav('goals')}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#EDE5D6] text-xs cursor-pointer"
                    >
                      <span className="font-semibold text-[#3B281B]">{g.title}</span>
                      <span className="tabular-nums text-[#5A7B41] font-semibold">
                        {formatCurrency(g.savedAmount, currency)} / {formatCurrency(g.targetAmount, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchResults.matchedRec.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6857] px-2 mb-1">
                    Recurring Commitments
                  </p>
                  {searchResults.matchedRec.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => handleNav('recurring')}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-[#EDE5D6] text-xs cursor-pointer"
                    >
                      <span className="font-semibold text-[#3B281B]">{r.name}</span>
                      <span className="tabular-nums text-[#5A3E2B] font-semibold">
                        {formatCurrency(r.amount, currency)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#7D6857] px-2 mb-1">
                  Features & Navigation
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {searchResults.matchedRoutes.map((item) => (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleNav(item.route)}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-[#EDE5D6] text-xs font-medium text-[#3B281B] cursor-pointer text-left"
                    >
                      {item.icon}
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
