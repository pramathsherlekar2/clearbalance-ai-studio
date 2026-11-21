export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP';

export type TransactionCategory =
  | 'Food & Dining'
  | 'Rent & Bills'
  | 'Housing'
  | 'Utilities'
  | 'Transportation'
  | 'Healthcare'
  | 'Education'
  | 'Entertainment'
  | 'Shopping'
  | 'Travel'
  | 'Subscriptions'
  | 'Transfers'
  | 'Salary'
  | 'Income'
  | 'Investments'
  | 'Other';

export const TRANSACTION_CATEGORIES: TransactionCategory[] = [
  'Food & Dining',
  'Rent & Bills',
  'Housing',
  'Utilities',
  'Transportation',
  'Healthcare',
  'Education',
  'Entertainment',
  'Shopping',
  'Travel',
  'Subscriptions',
  'Transfers',
  'Salary',
  'Income',
  'Investments',
  'Other',
];

export const EXPENSE_CATEGORIES: TransactionCategory[] = [
  'Food & Dining',
  'Rent & Bills',
  'Housing',
  'Utilities',
  'Transportation',
  'Healthcare',
  'Education',
  'Entertainment',
  'Shopping',
  'Travel',
  'Subscriptions',
  'Other',
];

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  currency: CurrencyCode;
  monthlyIncome: number;
  fixedExpenses: number;
  emergencyFund: number;
  liabilities: number;
  liabilityCount?: number;
  savingsTargetRate: number;
  notificationsEnabled: boolean;
  onboardingCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Transaction {
  id: string;
  userId: string;
  merchant: string;
  amount: number;
  type: 'income' | 'expense';
  category: TransactionCategory;
  date: string; // YYYY-MM-DD
  confidence: number;
  source: 'manual' | 'csv' | 'pdf' | 'sms';
  notes: string;
  reference?: string;
  isRecurring: boolean;
  excludeFromIncome?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CategoryRule {
  id: string;
  userId: string;
  merchantPattern: string;
  category: TransactionCategory;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RecurringPayment {
  id: string;
  userId: string;
  name: string;
  kind: 'income' | 'rent' | 'bill' | 'emi' | 'subscription';
  amount: number;
  previousAmount: number;
  frequency: 'Monthly' | 'Quarterly' | 'Yearly';
  nextDate: string;
  status: 'Active' | 'Fixed' | 'Paused' | 'Cancelled' | 'Incorrect';
  lastUsedDate: string;
  priceIncreased: boolean;
  potentiallyUnused: boolean;
  usageConfirmed?: 'unconfirmed' | 'used' | 'unused';
  detectedFromTransactions?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FinancialGoal {
  id: string;
  userId: string;
  title: string;
  category: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string;
  monthlyContribution: number;
  status: 'on_track' | 'behind' | 'completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SavedScenario {
  id: string;
  userId: string;
  kind: 'what_if' | 'life_event' | 'purchase_check';
  title: string;
  summary: string;
  monthlyDelta: number;
  savingsImpact: number;
  runwayMonths: number;
  goalDelayMonths: number;
  scenarioJson?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SpendingNudge {
  id: string;
  userId: string;
  title: string;
  category: string;
  message: string;
  severity: 'warning' | 'positive' | 'info';
  deviationPercent: number;
  dismissed: boolean;
  read?: boolean;
  relatedRoute?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ProfileSnapshot {
  id: string;
  userId: string;
  label: string;
  monthlyIncome: number;
  monthlyExpenses: number;
  savingsRate: number;
  healthScore: number;
  netBalance: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface EducationProgress {
  id: string;
  userId: string;
  lessonId: string;
  completed: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AnomalyType =
  | 'large_amount'
  | 'duplicate_charge'
  | 'unusual_merchant'
  | 'category_spike'
  | 'pattern_shift';

export interface FinancialAnomaly {
  id: string;
  userId: string;
  transactionId: string;
  title: string;
  category: string;
  merchant: string;
  amount: number;
  date: string;
  anomalyType: AnomalyType;
  severity: 'high' | 'medium' | 'low';
  reason: string;
  aiExplanation: string;
  status: 'pending' | 'valid' | 'incorrect' | 'reviewed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DebtAccount {
  id: string;
  userId: string;
  name: string;
  lender: string;
  principal: number;
  outstandingBalance: number;
  interestRateApr: number;
  emiAmount: number;
  minimumPayment: number;
  dueDay: number;
  paymentsMade: number;
  status: 'active' | 'paid_off';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type CalendarEventCategory =
  | 'salary'
  | 'rent'
  | 'emi'
  | 'credit_card'
  | 'subscription'
  | 'insurance'
  | 'utility'
  | 'savings'
  | 'goal';

export interface CalendarEvent {
  id: string;
  userId: string;
  title: string;
  category: CalendarEventCategory;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  recurrence: 'once' | 'Monthly' | 'Quarterly' | 'Yearly';
  status: 'expected' | 'completed';
  completedDate: string;
  linkedRecurringId: string;
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ImportLog {
  id: string;
  userId: string;
  fileName: string;
  source: 'csv' | 'pdf' | 'sms';
  totalExtracted: number;
  importedCount: number;
  duplicateCount: number;
  skippedCount: number;
  status: 'success' | 'partial' | 'rejected_non_financial' | 'error';
  summaryNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Household {
  id: string;
  name: string;
  ownerId: string;
  currency: CurrencyCode;
  monthlyBudget: number;
  memberIds: string[];
  adminIds: string[];
  memberCount: number;
  lastInviteCode?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseholdMember {
  id: string; // memberUid
  householdId: string;
  userId: string;
  displayName: string;
  role: 'admin' | 'member';
  memberIds: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseholdInvite {
  id: string; // inviteCode
  inviteCode: string;
  householdId: string;
  householdName: string;
  createdBy: string;
  status: 'active' | 'accepted' | 'revoked';
  acceptedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseholdExpense {
  id: string;
  householdId: string;
  title: string;
  category: string;
  amount: number;
  paidByUid: string;
  paidByName: string;
  splitMode: 'equal' | 'custom';
  shares: Record<string, number>;
  date: string;
  notes: string;
  isSharedBill: boolean;
  billStatus: 'pending' | 'settled';
  memberIds: string[];
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseholdGoal {
  id: string;
  householdId: string;
  title: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string;
  lastContributorName: string;
  memberIds: string[];
  createdBy: string;
  status: 'active' | 'completed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReconciliationLog {
  id: string;
  userId: string;
  fileName: string;
  statementPeriod: string;
  openingBalance: number;
  closingBalance: number;
  matchedCount: number;
  missingCount: number;
  duplicateCount: number;
  discrepancyCount: number;
  summaryNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ScamCheckRecord {
  id: string;
  userId: string;
  inputSnippet: string;
  riskLevel: 'Low' | 'Medium' | 'High' | 'Critical';
  confidence: number;
  explanation: string;
  indicatorsSummary: string;
  analysisSource: 'ai' | 'local';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MonthlyBudget {
  id: string; // deterministic: budget_YYYY_MM
  userId: string;
  period: string; // YYYY-MM
  overallLimit: number;
  categoryLimits: Partial<Record<TransactionCategory, number>>;
  carryForwardEnabled: boolean;
  carryForwardAmount: number;
  triggeredAlerts: string[];
  notes: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AppRoute =
  | 'dashboard'
  | 'transactions'
  | 'category-learning'
  | 'budgets'
  | 'reconciliation'
  | 'recurring'
  | 'subscriptions'
  | 'calendar'
  | 'profile'
  | 'goals'
  | 'debt-planner'
  | 'irregular-income'
  | 'what-if'
  | 'life-event'
  | 'anomalies'
  | 'scam-safety'
  | 'data-confidence'
  | 'household'
  | 'reports'
  | 'learn'
  | 'financial-twin'
  | 'nudges'
  | 'settings';
