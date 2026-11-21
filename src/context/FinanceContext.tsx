import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from '../lib/firebase';
import {
  ensureUserProfile,
  subscribeAnomalies,
  subscribeCalendarEvents,
  subscribeCategoryRules,
  subscribeDebts,
  subscribeEducationProgress,
  subscribeGoals,
  subscribeHouseholdExpenses,
  subscribeHouseholdGoals,
  subscribeHouseholdMembers,
  subscribeImportLogs,
  subscribeNudges,
  subscribeProfileHistory,
  subscribeRecurringPayments,
  subscribeSavedScenarios,
  subscribeTransactions,
  subscribeUserHouseholds,
  subscribeUserProfile,
} from '../lib/firestoreService';
import {
  ComputedFinancialModel,
  computeFinancialModel,
} from '../lib/formatters';
import {
  CalendarEvent,
  CategoryRule,
  DebtAccount,
  EducationProgress,
  FinancialAnomaly,
  FinancialGoal,
  Household,
  HouseholdExpense,
  HouseholdGoal,
  HouseholdMember,
  ImportLog,
  ProfileSnapshot,
  RecurringPayment,
  SavedScenario,
  SpendingNudge,
  Transaction,
  UserProfile,
} from '../types/finance';

interface FinanceContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  connectionError: string | null;
  profile: UserProfile | null;
  transactions: Transaction[];
  categoryRules: CategoryRule[];
  recurringPayments: RecurringPayment[];
  goals: FinancialGoal[];
  savedScenarios: SavedScenario[];
  nudges: SpendingNudge[];
  profileHistory: ProfileSnapshot[];
  educationProgress: EducationProgress[];
  anomalies: FinancialAnomaly[];
  debts: DebtAccount[];
  calendarEvents: CalendarEvent[];
  importLogs: ImportLog[];
  households: Household[];
  activeHouseholdId: string | null;
  setActiveHouseholdId: (id: string | null) => void;
  householdMembers: HouseholdMember[];
  householdExpenses: HouseholdExpense[];
  householdGoals: HouseholdGoal[];
  timeframe: 'this_month' | 'last_month' | 'all_time';
  setTimeframe: (tf: 'this_month' | 'last_month' | 'all_time') => void;
  model: ComputedFinancialModel;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const FinanceContext = createContext<FinanceContextValue | undefined>(undefined);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categoryRules, setCategoryRules] = useState<CategoryRule[]>([]);
  const [recurringPayments, setRecurringPayments] = useState<RecurringPayment[]>([]);
  const [goals, setGoals] = useState<FinancialGoal[]>([]);
  const [savedScenarios, setSavedScenarios] = useState<SavedScenario[]>([]);
  const [nudges, setNudges] = useState<SpendingNudge[]>([]);
  const [profileHistory, setProfileHistory] = useState<ProfileSnapshot[]>([]);
  const [educationProgress, setEducationProgress] = useState<EducationProgress[]>([]);

  // New module states
  const [anomalies, setAnomalies] = useState<FinancialAnomaly[]>([]);
  const [debts, setDebts] = useState<DebtAccount[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [importLogs, setImportLogs] = useState<ImportLog[]>([]);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [activeHouseholdId, setActiveHouseholdId] = useState<string | null>(null);
  const [householdMembers, setHouseholdMembers] = useState<HouseholdMember[]>([]);
  const [householdExpenses, setHouseholdExpenses] = useState<HouseholdExpense[]>([]);
  const [householdGoals, setHouseholdGoals] = useState<HouseholdGoal[]>([]);

  const [timeframe, setTimeframe] = useState<'this_month' | 'last_month' | 'all_time'>('this_month');

  useEffect(() => {
    testFirestoreConnection().then((ok) => {
      if (!ok) {
        setConnectionError('Unable to reach Cloud Firestore. Please check your network or Firebase setup.');
      }
    });

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        setDataLoading(true);
        try {
          await ensureUserProfile(
            firebaseUser.uid,
            firebaseUser.displayName || 'Member',
            firebaseUser.email || 'user@clearbalance.app'
          );
        } catch (err) {
          setConnectionError(err instanceof Error ? err.message : 'Could not initialize user profile.');
        } finally {
          setDataLoading(false);
        }
      } else {
        setProfile(null);
        setTransactions([]);
        setCategoryRules([]);
        setRecurringPayments([]);
        setGoals([]);
        setSavedScenarios([]);
        setNudges([]);
        setProfileHistory([]);
        setEducationProgress([]);
        setAnomalies([]);
        setDebts([]);
        setCalendarEvents([]);
        setImportLogs([]);
        setHouseholds([]);
        setActiveHouseholdId(null);
        setHouseholdMembers([]);
        setHouseholdExpenses([]);
        setHouseholdGoals([]);
      }
      setAuthReady(true);
    });

    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const uid = user.uid;
    const unsubs = [
      subscribeUserProfile(uid, setProfile),
      subscribeTransactions(uid, setTransactions),
      subscribeCategoryRules(uid, setCategoryRules),
      subscribeRecurringPayments(uid, setRecurringPayments),
      subscribeGoals(uid, setGoals),
      subscribeSavedScenarios(uid, setSavedScenarios),
      subscribeNudges(uid, setNudges),
      subscribeProfileHistory(uid, setProfileHistory),
      subscribeEducationProgress(uid, setEducationProgress),
      subscribeAnomalies(uid, setAnomalies),
      subscribeDebts(uid, setDebts),
      subscribeCalendarEvents(uid, setCalendarEvents),
      subscribeImportLogs(uid, setImportLogs),
      subscribeUserHouseholds(uid, (items) => {
        setHouseholds(items);
        setActiveHouseholdId((prev) =>
          prev && items.some((h) => h.id === prev) ? prev : items[0]?.id ?? null
        );
      }),
    ];

    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user || !activeHouseholdId) {
      setHouseholdMembers([]);
      setHouseholdExpenses([]);
      setHouseholdGoals([]);
      return;
    }
    const uid = user.uid;
    const unsubs = [
      subscribeHouseholdMembers(activeHouseholdId, uid, setHouseholdMembers),
      subscribeHouseholdExpenses(activeHouseholdId, uid, setHouseholdExpenses),
      subscribeHouseholdGoals(activeHouseholdId, uid, setHouseholdGoals),
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [authReady, user, activeHouseholdId]);

  const model = useMemo(
    () => computeFinancialModel(profile, transactions, recurringPayments, goals, timeframe),
    [profile, transactions, recurringPayments, goals, timeframe]
  );

  const signInWithGoogle = async () => {
    setConnectionError(null);
    await signInWithPopup(auth, googleProvider);
  };

  const logout = async () => {
    await signOut(auth);
  };

  return (
    <FinanceContext.Provider
      value={{
        user,
        authReady,
        dataLoading,
        connectionError,
        profile,
        transactions,
        categoryRules,
        recurringPayments,
        goals,
        savedScenarios,
        nudges,
        profileHistory,
        educationProgress,
        anomalies,
        debts,
        calendarEvents,
        importLogs,
        households,
        activeHouseholdId,
        setActiveHouseholdId,
        householdMembers,
        householdExpenses,
        householdGoals,
        timeframe,
        setTimeframe,
        model,
        signInWithGoogle,
        logout,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}
