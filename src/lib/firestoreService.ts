import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CalendarEvent,
  CategoryRule,
  CurrencyCode,
  DebtAccount,
  EducationProgress,
  FinancialAnomaly,
  FinancialGoal,
  Household,
  HouseholdExpense,
  HouseholdGoal,
  HouseholdInvite,
  HouseholdMember,
  ImportLog,
  MonthlyBudget,
  ProfileSnapshot,
  ReconciliationLog,
  RecurringPayment,
  SavedScenario,
  ScamCheckRecord,
  SpendingNudge,
  Transaction,
  TransactionCategory,
  TRANSACTION_CATEGORIES,
  UserProfile,
} from '../types/finance';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return cleaned || `id_${Date.now()}`;
}

export function generateRecordId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return sanitizeId(`${prefix}_${Date.now()}_${rand}`);
}

function clampCategory(cat: string): TransactionCategory {
  return (TRANSACTION_CATEGORIES as string[]).includes(cat)
    ? (cat as TransactionCategory)
    : 'Other';
}

export async function ensureUserProfile(
  userId: string,
  displayName: string,
  email: string
): Promise<UserProfile> {
  const userRef = doc(db, 'users', userId);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const cleanName = (displayName || email.split('@')[0] || 'Member').trim().slice(0, 100);
    const initialProfile: UserProfile = {
      userId,
      displayName: cleanName,
      email: email.slice(0, 200),
      currency: 'INR',
      monthlyIncome: 0,
      fixedExpenses: 0,
      emergencyFund: 0,
      liabilities: 0,
      liabilityCount: 0,
      savingsTargetRate: 25,
      notificationsEnabled: true,
      onboardingCompleted: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(userRef, initialProfile);
    return initialProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${userId}`);
  }
}

export async function syncExpectedSalaryRecurring(
  userId: string,
  monthlyIncome: number
): Promise<void> {
  const id = 'rec_expected_salary';
  const docRef = doc(db, 'users', userId, 'recurringPayments', id);
  const path = `users/${userId}/recurringPayments/${id}`;
  try {
    const existing = await getDoc(docRef);
    if (monthlyIncome <= 0) {
      if (existing.exists()) {
        await deleteDoc(docRef);
      }
      return;
    }

    const now = new Date();
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextDate = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-01`;
    const todayIso = now.toISOString().slice(0, 10);

    if (existing.exists()) {
      const prevAmt = Number((existing.data() as { amount?: number }).amount ?? monthlyIncome);
      await updateDoc(docRef, {
        name: 'Expected Monthly Salary',
        kind: 'income',
        amount: Math.max(1, monthlyIncome),
        previousAmount: prevAmt,
        frequency: 'Monthly',
        nextDate,
        status: 'Fixed',
        lastUsedDate: todayIso,
        priceIncreased: monthlyIncome > prevAmt,
        potentiallyUnused: false,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        userId,
        name: 'Expected Monthly Salary',
        kind: 'income',
        amount: Math.max(1, monthlyIncome),
        previousAmount: Math.max(1, monthlyIncome),
        frequency: 'Monthly',
        nextDate,
        status: 'Fixed',
        lastUsedDate: todayIso,
        priceIncreased: false,
        potentiallyUnused: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  userId: string,
  updates: Partial<{
    displayName: string;
    currency: CurrencyCode;
    monthlyIncome: number;
    fixedExpenses: number;
    emergencyFund: number;
    liabilities: number;
    liabilityCount: number;
    savingsTargetRate: number;
    notificationsEnabled: boolean;
    onboardingCompleted: boolean;
  }>
): Promise<void> {
  const path = `users/${userId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) clean.displayName = updates.displayName.trim().slice(0, 100) || 'Member';
    if (updates.currency !== undefined) clean.currency = updates.currency;
    if (updates.monthlyIncome !== undefined) clean.monthlyIncome = Math.max(0, Number(updates.monthlyIncome) || 0);
    if (updates.fixedExpenses !== undefined) clean.fixedExpenses = Math.max(0, Number(updates.fixedExpenses) || 0);
    if (updates.emergencyFund !== undefined) clean.emergencyFund = Math.max(0, Number(updates.emergencyFund) || 0);
    if (updates.liabilities !== undefined) clean.liabilities = Math.max(0, Number(updates.liabilities) || 0);
    if (updates.liabilityCount !== undefined) {
      clean.liabilityCount = Math.min(1000, Math.max(0, Math.round(Number(updates.liabilityCount) || 0)));
    }
    if (updates.savingsTargetRate !== undefined) {
      clean.savingsTargetRate = Math.min(100, Math.max(0, Number(updates.savingsTargetRate) || 0));
    }
    if (updates.notificationsEnabled !== undefined) clean.notificationsEnabled = Boolean(updates.notificationsEnabled);
    if (updates.onboardingCompleted !== undefined) clean.onboardingCompleted = Boolean(updates.onboardingCompleted);

    await updateDoc(doc(db, 'users', userId), clean);

    if (updates.monthlyIncome !== undefined) {
      await syncExpectedSalaryRecurring(userId, Math.max(0, Number(updates.monthlyIncome) || 0));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserProfile(
  userId: string,
  onData: (profile: UserProfile | null) => void
): Unsubscribe {
  const path = `users/${userId}`;
  return onSnapshot(
    doc(db, 'users', userId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => handleFirestoreError(error, OperationType.GET, path)
  );
}

function subscribeUserSubcollection<T>(
  userId: string,
  subcollection: string,
  onData: (items: T[]) => void
): Unsubscribe {
  const path = `users/${userId}/${subcollection}`;
  const q = query(collection(db, 'users', userId, subcollection), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as T);
      onData(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export const subscribeTransactions = (userId: string, cb: (items: Transaction[]) => void) =>
  subscribeUserSubcollection<Transaction>(userId, 'transactions', (items) => {
    cb([...items].sort((a, b) => b.date.localeCompare(a.date)));
  });

export const subscribeCategoryRules = (userId: string, cb: (items: CategoryRule[]) => void) =>
  subscribeUserSubcollection<CategoryRule>(userId, 'categoryRules', cb);

export const subscribeRecurringPayments = (userId: string, cb: (items: RecurringPayment[]) => void) =>
  subscribeUserSubcollection<RecurringPayment>(userId, 'recurringPayments', cb);

export const subscribeGoals = (userId: string, cb: (items: FinancialGoal[]) => void) =>
  subscribeUserSubcollection<FinancialGoal>(userId, 'goals', cb);

export const subscribeSavedScenarios = (userId: string, cb: (items: SavedScenario[]) => void) =>
  subscribeUserSubcollection<SavedScenario>(userId, 'savedScenarios', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeNudges = (userId: string, cb: (items: SpendingNudge[]) => void) =>
  subscribeUserSubcollection<SpendingNudge>(userId, 'nudges', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeProfileHistory = (userId: string, cb: (items: ProfileSnapshot[]) => void) =>
  subscribeUserSubcollection<ProfileSnapshot>(userId, 'profileHistory', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeEducationProgress = (userId: string, cb: (items: EducationProgress[]) => void) =>
  subscribeUserSubcollection<EducationProgress>(userId, 'educationProgress', cb);

export const subscribeAnomalies = (userId: string, cb: (items: FinancialAnomaly[]) => void) =>
  subscribeUserSubcollection<FinancialAnomaly>(userId, 'anomalies', (items) => {
    cb([...items].sort((a, b) => b.date.localeCompare(a.date)));
  });

export const subscribeDebts = (userId: string, cb: (items: DebtAccount[]) => void) =>
  subscribeUserSubcollection<DebtAccount>(userId, 'debts', (items) => {
    cb([...items].sort((a, b) => b.interestRateApr - a.interestRateApr));
  });

export const subscribeCalendarEvents = (userId: string, cb: (items: CalendarEvent[]) => void) =>
  subscribeUserSubcollection<CalendarEvent>(userId, 'calendarEvents', (items) => {
    cb([...items].sort((a, b) => a.dueDate.localeCompare(b.dueDate)));
  });

export const subscribeImportLogs = (userId: string, cb: (items: ImportLog[]) => void) =>
  subscribeUserSubcollection<ImportLog>(userId, 'importLogs', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeReconciliationLogs = (
  userId: string,
  cb: (items: ReconciliationLog[]) => void
) =>
  subscribeUserSubcollection<ReconciliationLog>(userId, 'reconciliationLogs', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeScamChecks = (
  userId: string,
  cb: (items: ScamCheckRecord[]) => void
) =>
  subscribeUserSubcollection<ScamCheckRecord>(userId, 'scamChecks', (items) => {
    cb(
      [...items].sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      })
    );
  });

export const subscribeBudgets = (
  userId: string,
  cb: (items: MonthlyBudget[]) => void
) =>
  subscribeUserSubcollection<MonthlyBudget>(userId, 'budgets', (items) => {
    cb([...items].sort((a, b) => b.period.localeCompare(a.period)));
  });

// Transactions CRUD
export async function addTransaction(
  userId: string,
  tx: Omit<Transaction, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = generateRecordId('tx');
  const path = `users/${userId}/transactions/${id}`;
  try {
    const payload: Record<string, unknown> = {
      userId,
      merchant: tx.merchant.trim().slice(0, 120) || 'Merchant',
      amount: Math.max(0.01, Number(tx.amount) || 1),
      type: tx.type === 'income' ? 'income' : 'expense',
      category: clampCategory(tx.category),
      date: /^\d{4}-\d{2}-\d{2}$/.test(tx.date) ? tx.date : new Date().toISOString().slice(0, 10),
      confidence: Math.min(100, Math.max(0, Math.round(tx.confidence ?? 95))),
      source: tx.source ?? 'manual',
      notes: (tx.notes ?? '').slice(0, 300),
      isRecurring: Boolean(tx.isRecurring),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (tx.reference && tx.reference.trim().length > 0) {
      payload.reference = tx.reference.trim().slice(0, 80);
    }
    await setDoc(doc(db, 'users', userId, 'transactions', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface BatchImportResult<T> {
  succeededCount: number;
  failedItems: T[];
  errors: string[];
}

export async function addTransactionsBatchChunked<
  T extends Omit<Transaction, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
>(
  userId: string,
  items: T[],
  onProgress?: (completed: number, total: number, batchIndex: number, totalBatches: number) => void,
  chunkSize = 50
): Promise<BatchImportResult<T>> {
  const total = items.length;
  if (total === 0) {
    return { succeededCount: 0, failedItems: [], errors: [] };
  }

  const totalBatches = Math.ceil(total / chunkSize);
  let succeededCount = 0;
  const failedItems: T[] = [];
  const errors: string[] = [];

  for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
    const start = batchIdx * chunkSize;
    const chunk = items.slice(start, start + chunkSize);

    let committed = false;
    let lastErr: unknown = null;

    for (let attempt = 0; attempt < 2 && !committed; attempt++) {
      try {
        const batch = writeBatch(db);
        for (let i = 0; i < chunk.length; i++) {
          const tx = chunk[i];
          const id = sanitizeId(`tx_${Date.now()}_${batchIdx}_${i}_${Math.random().toString(36).slice(2, 6)}`);
          const payload: Record<string, unknown> = {
            userId,
            merchant: tx.merchant.trim().slice(0, 120) || 'Merchant',
            amount: Math.max(0.01, Number(tx.amount) || 1),
            type: tx.type === 'income' ? 'income' : 'expense',
            category: clampCategory(tx.category),
            date: /^\d{4}-\d{2}-\d{2}$/.test(tx.date) ? tx.date : new Date().toISOString().slice(0, 10),
            confidence: Math.min(100, Math.max(0, Math.round(tx.confidence ?? 88))),
            source: tx.source ?? 'csv',
            notes: (tx.notes ?? '').slice(0, 300),
            isRecurring: Boolean(tx.isRecurring),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (tx.reference && tx.reference.trim().length > 0) {
            payload.reference = tx.reference.trim().slice(0, 80);
          }
          batch.set(doc(db, 'users', userId, 'transactions', id), payload);
        }
        await batch.commit();
        committed = true;
        succeededCount += chunk.length;
      } catch (err) {
        lastErr = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }

    if (!committed) {
      failedItems.push(...chunk);
      errors.push(
        lastErr instanceof Error ? lastErr.message : `Batch ${batchIdx + 1} failed to persist.`
      );
    }

    onProgress?.(Math.min(total, start + chunk.length), total, batchIdx + 1, totalBatches);
  }

  return { succeededCount, failedItems, errors };
}

export async function updateTransactionCategory(
  userId: string,
  txId: string,
  category: TransactionCategory
): Promise<void> {
  const path = `users/${userId}/transactions/${txId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'transactions', txId), {
      category: clampCategory(category),
      confidence: 100,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTransactionFields(
  userId: string,
  txId: string,
  updates: Partial<{
    merchant: string;
    amount: number;
    type: 'income' | 'expense';
    category: TransactionCategory;
    date: string;
    notes: string;
    reference: string;
    isRecurring: boolean;
    excludeFromIncome: boolean;
  }>
): Promise<void> {
  const path = `users/${userId}/transactions/${txId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.merchant !== undefined) clean.merchant = updates.merchant.trim().slice(0, 120) || 'Merchant';
    if (updates.amount !== undefined) clean.amount = Math.max(0.01, Number(updates.amount) || 1);
    if (updates.type !== undefined) clean.type = updates.type === 'income' ? 'income' : 'expense';
    if (updates.category !== undefined) clean.category = clampCategory(updates.category);
    if (updates.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(updates.date)) clean.date = updates.date;
    if (updates.notes !== undefined) clean.notes = updates.notes.slice(0, 300);
    if (updates.reference !== undefined) clean.reference = updates.reference.trim().slice(0, 80);
    if (updates.isRecurring !== undefined) clean.isRecurring = Boolean(updates.isRecurring);
    if (updates.excludeFromIncome !== undefined) clean.excludeFromIncome = Boolean(updates.excludeFromIncome);
    await updateDoc(doc(db, 'users', userId, 'transactions', txId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTransaction(userId: string, txId: string): Promise<void> {
  const path = `users/${userId}/transactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'transactions', txId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addReconciliationLog(
  userId: string,
  log: Omit<ReconciliationLog, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('recn');
  const path = `users/${userId}/reconciliationLogs/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'reconciliationLogs', id), {
      userId,
      fileName: log.fileName.trim().slice(0, 140) || 'Statement Reconciliation',
      statementPeriod: log.statementPeriod.trim().slice(0, 60) || 'Uploaded Period',
      openingBalance: Number(log.openingBalance) || 0,
      closingBalance: Number(log.closingBalance) || 0,
      matchedCount: Math.max(0, Math.round(log.matchedCount)),
      missingCount: Math.max(0, Math.round(log.missingCount)),
      duplicateCount: Math.max(0, Math.round(log.duplicateCount)),
      discrepancyCount: Math.max(0, Math.round(log.discrepancyCount)),
      summaryNote: log.summaryNote.trim().slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addScamCheck(
  userId: string,
  record: Omit<ScamCheckRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('scm');
  const path = `users/${userId}/scamChecks/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'scamChecks', id), {
      userId,
      inputSnippet: record.inputSnippet.trim().slice(0, 400) || 'Checked message',
      riskLevel: record.riskLevel,
      confidence: Math.min(100, Math.max(0, Math.round(record.confidence))),
      explanation: record.explanation.trim().slice(0, 500) || 'Static pattern inspection complete.',
      indicatorsSummary: record.indicatorsSummary.trim().slice(0, 400),
      analysisSource: record.analysisSource === 'ai' ? 'ai' : 'local',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteScamCheck(userId: string, checkId: string): Promise<void> {
  const path = `users/${userId}/scamChecks/${checkId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'scamChecks', checkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Import Audit Logs
export async function addImportLog(
  userId: string,
  log: Omit<ImportLog, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('imp');
  const path = `users/${userId}/importLogs/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'importLogs', id), {
      userId,
      fileName: log.fileName.trim().slice(0, 140) || 'Statement Upload',
      source: log.source,
      totalExtracted: Math.max(0, Math.round(log.totalExtracted)),
      importedCount: Math.max(0, Math.round(log.importedCount)),
      duplicateCount: Math.max(0, Math.round(log.duplicateCount)),
      skippedCount: Math.max(0, Math.round(log.skippedCount)),
      status: log.status,
      summaryNote: log.summaryNote.trim().slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Category Rules
export async function saveCategoryRule(
  userId: string,
  merchantPattern: string,
  category: TransactionCategory
): Promise<void> {
  const id = sanitizeId(`rule_${merchantPattern.toLowerCase()}`);
  const path = `users/${userId}/categoryRules/${id}`;
  try {
    const existing = await getDoc(doc(db, 'users', userId, 'categoryRules', id));
    if (existing.exists()) {
      await updateDoc(doc(db, 'users', userId, 'categoryRules', id), {
        merchantPattern: merchantPattern.trim().slice(0, 120),
        category: clampCategory(category),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', userId, 'categoryRules', id), {
        userId,
        merchantPattern: merchantPattern.trim().slice(0, 120),
        category: clampCategory(category),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryRule(userId: string, ruleId: string): Promise<void> {
  const path = `users/${userId}/categoryRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'categoryRules', ruleId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Recurring Payments & Subscriptions
export async function addRecurringPayment(
  userId: string,
  item: Omit<RecurringPayment, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = generateRecordId('rec');
  const path = `users/${userId}/recurringPayments/${id}`;
  try {
    const payload: Record<string, unknown> = {
      userId,
      name: item.name.trim().slice(0, 120),
      kind: item.kind,
      amount: Math.max(1, Number(item.amount) || 1),
      previousAmount: Math.max(0, Number(item.previousAmount) || 0),
      frequency: item.frequency,
      nextDate: /^\d{4}-\d{2}-\d{2}$/.test(item.nextDate) ? item.nextDate : new Date().toISOString().slice(0, 10),
      status: item.status,
      lastUsedDate: (item.lastUsedDate || new Date().toISOString().slice(0, 10)).slice(0, 20),
      priceIncreased: Boolean(item.priceIncreased),
      potentiallyUnused: Boolean(item.potentiallyUnused),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (item.usageConfirmed) {
      payload.usageConfirmed = item.usageConfirmed;
    }
    if (typeof item.detectedFromTransactions === 'boolean') {
      payload.detectedFromTransactions = item.detectedFromTransactions;
    }
    await setDoc(doc(db, 'users', userId, 'recurringPayments', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRecurringStatus(
  userId: string,
  id: string,
  status: RecurringPayment['status'],
  extra?: { usageConfirmed?: 'unconfirmed' | 'used' | 'unused'; potentiallyUnused?: boolean }
): Promise<void> {
  const path = `users/${userId}/recurringPayments/${id}`;
  try {
    const updates: Record<string, unknown> = {
      status,
      updatedAt: serverTimestamp(),
    };
    if (extra?.usageConfirmed !== undefined) {
      updates.usageConfirmed = extra.usageConfirmed;
    }
    if (extra?.potentiallyUnused !== undefined) {
      updates.potentiallyUnused = extra.potentiallyUnused;
    }
    await updateDoc(doc(db, 'users', userId, 'recurringPayments', id), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRecurringPayment(userId: string, id: string): Promise<void> {
  const path = `users/${userId}/recurringPayments/${id}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'recurringPayments', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Goals
export async function addGoal(
  userId: string,
  goal: Omit<FinancialGoal, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('goal');
  const path = `users/${userId}/goals/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'goals', id), {
      userId,
      title: goal.title.trim().slice(0, 100),
      category: goal.category.trim().slice(0, 50) || 'Savings',
      targetAmount: Math.max(1, Number(goal.targetAmount) || 1000),
      savedAmount: Math.max(0, Number(goal.savedAmount) || 0),
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate) ? goal.targetDate : '2027-06-01',
      monthlyContribution: Math.max(0, Number(goal.monthlyContribution) || 0),
      status: goal.savedAmount >= goal.targetAmount ? 'completed' : goal.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGoalProgress(
  userId: string,
  goalId: string,
  updates: Partial<{
    title: string;
    category: string;
    targetAmount: number;
    savedAmount: number;
    targetDate: string;
    monthlyContribution: number;
    status: 'on_track' | 'behind' | 'completed';
  }>
): Promise<void> {
  const path = `users/${userId}/goals/${goalId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'goals', goalId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGoal(userId: string, goalId: string): Promise<void> {
  const path = `users/${userId}/goals/${goalId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'goals', goalId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Scenarios
export async function saveSimulationScenario(
  userId: string,
  scenario: Omit<SavedScenario, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = generateRecordId('scn');
  const path = `users/${userId}/savedScenarios/${id}`;
  try {
    const payload: Record<string, unknown> = {
      userId,
      kind: scenario.kind,
      title: scenario.title.trim().slice(0, 120),
      summary: scenario.summary.trim().slice(0, 400),
      monthlyDelta: Number(scenario.monthlyDelta) || 0,
      savingsImpact: Number(scenario.savingsImpact) || 0,
      runwayMonths: Math.max(0, Number(scenario.runwayMonths) || 0),
      goalDelayMonths: Math.min(120, Math.max(-120, Number(scenario.goalDelayMonths) || 0)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (scenario.scenarioJson && scenario.scenarioJson.trim().length > 0) {
      payload.scenarioJson = scenario.scenarioJson.slice(0, 8000);
    }
    await setDoc(doc(db, 'users', userId, 'savedScenarios', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSavedScenario(
  userId: string,
  scenarioId: string,
  updates: Partial<{
    title: string;
    summary: string;
    monthlyDelta: number;
    savingsImpact: number;
    runwayMonths: number;
    goalDelayMonths: number;
    scenarioJson: string;
  }>
): Promise<void> {
  const path = `users/${userId}/savedScenarios/${scenarioId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 120) || 'Scenario';
    if (updates.summary !== undefined) clean.summary = updates.summary.trim().slice(0, 400) || 'Scenario summary';
    if (updates.monthlyDelta !== undefined) clean.monthlyDelta = Number(updates.monthlyDelta) || 0;
    if (updates.savingsImpact !== undefined) clean.savingsImpact = Number(updates.savingsImpact) || 0;
    if (updates.runwayMonths !== undefined) clean.runwayMonths = Math.max(0, Number(updates.runwayMonths) || 0);
    if (updates.goalDelayMonths !== undefined) clean.goalDelayMonths = Math.min(120, Math.max(-120, Number(updates.goalDelayMonths) || 0));
    if (updates.scenarioJson !== undefined) clean.scenarioJson = updates.scenarioJson.slice(0, 8000);
    await updateDoc(doc(db, 'users', userId, 'savedScenarios', scenarioId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSavedScenario(userId: string, scenarioId: string): Promise<void> {
  const path = `users/${userId}/savedScenarios/${scenarioId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'savedScenarios', scenarioId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Nudges & Persistent Notifications
export async function addSpendingNudge(
  userId: string,
  nudge: Omit<SpendingNudge, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('ndg');
  const path = `users/${userId}/nudges/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'nudges', id), {
      userId,
      title: nudge.title.trim().slice(0, 120),
      category: nudge.category.trim().slice(0, 60),
      message: nudge.message.trim().slice(0, 400),
      severity: nudge.severity,
      deviationPercent: Number(nudge.deviationPercent) || 0,
      dismissed: Boolean(nudge.dismissed),
      read: Boolean(nudge.read ?? false),
      relatedRoute: (nudge.relatedRoute || (nudge.severity === 'warning' ? 'what-if' : 'transactions')).slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function addSpendingNudgeIfUnique(
  userId: string,
  nudge: Omit<SpendingNudge, 'id' | 'userId' | 'createdAt' | 'updatedAt'>,
  existingNudges: SpendingNudge[],
  notificationsEnabled = true
): Promise<boolean> {
  if (!notificationsEnabled) return false;
  const normKey = `${nudge.title.trim().toLowerCase()}|${nudge.category.trim().toLowerCase()}`;
  const duplicate = existingNudges.some(
    (n) => !n.dismissed && `${n.title.trim().toLowerCase()}|${n.category.trim().toLowerCase()}` === normKey
  );
  if (duplicate) return false;
  await addSpendingNudge(userId, nudge);
  return true;
}

export async function markNudgeAsRead(userId: string, nudgeId: string, read = true): Promise<void> {
  const path = `users/${userId}/nudges/${nudgeId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'nudges', nudgeId), {
      read,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNudgesAsRead(userId: string, nudgeIds: string[]): Promise<void> {
  if (nudgeIds.length === 0) return;
  const path = `users/${userId}/nudges`;
  try {
    const chunkSize = 450;
    for (let i = 0; i < nudgeIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const id of nudgeIds.slice(i, i + chunkSize)) {
        batch.update(doc(db, 'users', userId, 'nudges', id), {
          read: true,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function dismissNudge(userId: string, nudgeId: string): Promise<void> {
  const path = `users/${userId}/nudges/${nudgeId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'nudges', nudgeId), {
      dismissed: true,
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteNudge(userId: string, nudgeId: string): Promise<void> {
  const path = `users/${userId}/nudges/${nudgeId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'nudges', nudgeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Financial Anomalies CRUD
export async function saveAnomaliesBatch(
  userId: string,
  items: Array<Omit<FinancialAnomaly, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<number> {
  if (items.length === 0) return 0;
  const path = `users/${userId}/anomalies`;
  try {
    const batch = writeBatch(db);
    for (const item of items.slice(0, 40)) {
      const id = generateRecordId('anm');
      batch.set(doc(db, 'users', userId, 'anomalies', id), {
        userId,
        transactionId: item.transactionId.slice(0, 128),
        title: item.title.trim().slice(0, 120),
        category: item.category.trim().slice(0, 40) || 'Other',
        merchant: item.merchant.trim().slice(0, 120) || 'Merchant',
        amount: Math.max(0, Number(item.amount) || 0),
        date: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : new Date().toISOString().slice(0, 10),
        anomalyType: item.anomalyType,
        severity: item.severity,
        reason: item.reason.trim().slice(0, 320),
        aiExplanation: (item.aiExplanation ?? '').slice(0, 500),
        status: item.status ?? 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return Math.min(items.length, 40);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAnomalyStatus(
  userId: string,
  anomalyId: string,
  updates: Partial<{ status: FinancialAnomaly['status']; aiExplanation: string }>
): Promise<void> {
  const path = `users/${userId}/anomalies/${anomalyId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.aiExplanation !== undefined) clean.aiExplanation = updates.aiExplanation.slice(0, 500);
    await updateDoc(doc(db, 'users', userId, 'anomalies', anomalyId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnomaly(userId: string, anomalyId: string): Promise<void> {
  const path = `users/${userId}/anomalies/${anomalyId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'anomalies', anomalyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Debt Accounts CRUD (with automatic sync to profile.liabilities & liabilityCount)
export async function syncDebtSummaryToProfile(userId: string): Promise<void> {
  const q = query(collection(db, 'users', userId, 'debts'), where('userId', '==', userId));
  const snap = await getDocs(q);
  const activeDebts = snap.docs
    .map((d) => d.data() as DebtAccount)
    .filter((d) => d.status !== 'paid_off' && d.outstandingBalance > 0);
  const totalLiabilities = Math.round(activeDebts.reduce((s, d) => s + d.outstandingBalance, 0));
  await updateUserProfile(userId, {
    liabilities: totalLiabilities,
    liabilityCount: activeDebts.length,
  });
}

export async function addDebtAccount(
  userId: string,
  debt: Omit<DebtAccount, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('dbt');
  const path = `users/${userId}/debts/${id}`;
  try {
    const outstanding = Math.max(0, Number(debt.outstandingBalance) || 0);
    await setDoc(doc(db, 'users', userId, 'debts', id), {
      userId,
      name: debt.name.trim().slice(0, 100),
      lender: debt.lender.trim().slice(0, 100) || 'Lender',
      principal: Math.max(0, Number(debt.principal) || outstanding),
      outstandingBalance: outstanding,
      interestRateApr: Math.min(100, Math.max(0, Number(debt.interestRateApr) || 0)),
      emiAmount: Math.max(0, Number(debt.emiAmount) || 0),
      minimumPayment: Math.max(0, Number(debt.minimumPayment) || Number(debt.emiAmount) || 0),
      dueDay: Math.min(31, Math.max(1, Math.round(Number(debt.dueDay) || 5))),
      paymentsMade: Math.max(0, Math.round(Number(debt.paymentsMade) || 0)),
      status: outstanding <= 0 ? 'paid_off' : debt.status ?? 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await syncDebtSummaryToProfile(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDebtAccount(
  userId: string,
  debtId: string,
  updates: Partial<Omit<DebtAccount, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `users/${userId}/debts/${debtId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.name !== undefined) clean.name = updates.name.trim().slice(0, 100);
    if (updates.lender !== undefined) clean.lender = updates.lender.trim().slice(0, 100);
    if (updates.principal !== undefined) clean.principal = Math.max(0, Number(updates.principal) || 0);
    if (updates.outstandingBalance !== undefined) {
      const val = Math.max(0, Number(updates.outstandingBalance) || 0);
      clean.outstandingBalance = val;
      clean.status = val <= 0 ? 'paid_off' : updates.status ?? 'active';
    }
    if (updates.interestRateApr !== undefined) {
      clean.interestRateApr = Math.min(100, Math.max(0, Number(updates.interestRateApr) || 0));
    }
    if (updates.emiAmount !== undefined) clean.emiAmount = Math.max(0, Number(updates.emiAmount) || 0);
    if (updates.minimumPayment !== undefined) clean.minimumPayment = Math.max(0, Number(updates.minimumPayment) || 0);
    if (updates.dueDay !== undefined) clean.dueDay = Math.min(31, Math.max(1, Math.round(Number(updates.dueDay) || 5)));
    if (updates.paymentsMade !== undefined) clean.paymentsMade = Math.max(0, Math.round(Number(updates.paymentsMade) || 0));
    if (updates.status !== undefined && clean.status === undefined) clean.status = updates.status;

    await updateDoc(doc(db, 'users', userId, 'debts', debtId), clean);
    await syncDebtSummaryToProfile(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordDebtPayment(
  userId: string,
  debt: DebtAccount,
  paymentAmount: number
): Promise<void> {
  const cleanPay = Math.max(0, Number(paymentAmount) || 0);
  if (cleanPay <= 0) return;
  const newBalance = Math.max(0, Number((debt.outstandingBalance - cleanPay).toFixed(2)));
  await updateDebtAccount(userId, debt.id, {
    outstandingBalance: newBalance,
    paymentsMade: debt.paymentsMade + 1,
    status: newBalance <= 0 ? 'paid_off' : 'active',
  });
}

export async function deleteDebtAccount(userId: string, debtId: string): Promise<void> {
  const path = `users/${userId}/debts/${debtId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'debts', debtId));
    await syncDebtSummaryToProfile(userId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Smart Financial Calendar Events CRUD
export async function addCalendarEvent(
  userId: string,
  ev: Omit<CalendarEvent, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('cal');
  const path = `users/${userId}/calendarEvents/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'calendarEvents', id), {
      userId,
      title: ev.title.trim().slice(0, 120),
      category: ev.category,
      amount: Math.max(0, Number(ev.amount) || 0),
      dueDate: /^\d{4}-\d{2}-\d{2}$/.test(ev.dueDate) ? ev.dueDate : new Date().toISOString().slice(0, 10),
      recurrence: ev.recurrence ?? 'once',
      status: ev.status ?? 'expected',
      completedDate: ev.completedDate ?? '',
      linkedRecurringId: (ev.linkedRecurringId ?? '').slice(0, 128),
      notes: (ev.notes ?? '').slice(0, 240),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCalendarEvent(
  userId: string,
  eventId: string,
  updates: Partial<Omit<CalendarEvent, 'id' | 'userId' | 'createdAt' | 'updatedAt'>>
): Promise<void> {
  const path = `users/${userId}/calendarEvents/${eventId}`;
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.title !== undefined) clean.title = updates.title.trim().slice(0, 120);
    if (updates.category !== undefined) clean.category = updates.category;
    if (updates.amount !== undefined) clean.amount = Math.max(0, Number(updates.amount) || 0);
    if (updates.dueDate !== undefined) clean.dueDate = updates.dueDate;
    if (updates.recurrence !== undefined) clean.recurrence = updates.recurrence;
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.completedDate !== undefined) clean.completedDate = updates.completedDate.slice(0, 20);
    if (updates.notes !== undefined) clean.notes = updates.notes.slice(0, 240);
    await updateDoc(doc(db, 'users', userId, 'calendarEvents', eventId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCalendarEvent(userId: string, eventId: string): Promise<void> {
  const path = `users/${userId}/calendarEvents/${eventId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'calendarEvents', eventId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Living Financial Twin Snapshot
export async function saveProfileSnapshot(
  userId: string,
  snap: Omit<ProfileSnapshot, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('snap');
  const path = `users/${userId}/profileHistory/${id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'profileHistory', id), {
      userId,
      label: snap.label.slice(0, 100),
      monthlyIncome: Math.max(0, Number(snap.monthlyIncome) || 0),
      monthlyExpenses: Math.max(0, Number(snap.monthlyExpenses) || 0),
      savingsRate: Math.min(100, Number(snap.savingsRate) || 0),
      healthScore: Math.min(100, Math.max(0, Number(snap.healthScore) || 0)),
      netBalance: Number(snap.netBalance) || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// Education Progress
export async function toggleLessonCompletion(
  userId: string,
  lessonId: string,
  completed: boolean
): Promise<void> {
  const cleanLessonId = sanitizeId(lessonId);
  const path = `users/${userId}/educationProgress/${cleanLessonId}`;
  try {
    const existing = await getDoc(doc(db, 'users', userId, 'educationProgress', cleanLessonId));
    if (existing.exists()) {
      await updateDoc(doc(db, 'users', userId, 'educationProgress', cleanLessonId), {
        completed,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', userId, 'educationProgress', cleanLessonId), {
        userId,
        lessonId: cleanLessonId,
        completed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// Shared Household Finance (Consent-Based; Strict Isolation from Private User Data)
// =========================================================================

export function subscribeUserHouseholds(
  userId: string,
  cb: (items: Household[]) => void
): Unsubscribe {
  const path = 'households';
  const q = query(collection(db, 'households'), where('memberIds', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as Household));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeHouseholdMembers(
  householdId: string,
  userId: string,
  cb: (items: HouseholdMember[]) => void
): Unsubscribe {
  const path = `households/${householdId}/members`;
  const q = query(
    collection(db, 'households', householdId, 'members'),
    where('memberIds', 'array-contains', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as HouseholdMember));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeHouseholdExpenses(
  householdId: string,
  userId: string,
  cb: (items: HouseholdExpense[]) => void
): Unsubscribe {
  const path = `households/${householdId}/expenses`;
  const q = query(
    collection(db, 'households', householdId, 'expenses'),
    where('memberIds', 'array-contains', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as HouseholdExpense);
      cb([...list].sort((a, b) => b.date.localeCompare(a.date)));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export function subscribeHouseholdGoals(
  householdId: string,
  userId: string,
  cb: (items: HouseholdGoal[]) => void
): Unsubscribe {
  const path = `households/${householdId}/goals`;
  const q = query(
    collection(db, 'households', householdId, 'goals'),
    where('memberIds', 'array-contains', userId)
  );
  return onSnapshot(
    q,
    (snap) => {
      cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }) as HouseholdGoal));
    },
    (error) => handleFirestoreError(error, OperationType.LIST, path)
  );
}

export async function createHousehold(
  userId: string,
  displayName: string,
  name: string,
  currency: CurrencyCode,
  monthlyBudget: number
): Promise<string> {
  const householdId = generateRecordId('hh');
  const path = `households/${householdId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'households', householdId), {
      name: name.trim().slice(0, 80) || 'My Household',
      ownerId: userId,
      currency,
      monthlyBudget: Math.max(0, Number(monthlyBudget) || 0),
      memberIds: [userId],
      adminIds: [userId],
      memberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'households', householdId, 'members', userId), {
      householdId,
      userId,
      displayName: (displayName || 'Admin').trim().slice(0, 100),
      role: 'admin',
      memberIds: [userId],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return householdId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createHouseholdInvite(
  household: Household,
  createdByUid: string
): Promise<string> {
  const code = `CBH-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const path = `householdInvites/${code}`;
  try {
    await setDoc(doc(db, 'householdInvites', code), {
      inviteCode: code,
      householdId: household.id,
      householdName: household.name.slice(0, 80),
      createdBy: createdByUid,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function redeemHouseholdInvite(
  inviteCodeRaw: string,
  userId: string,
  displayName: string
): Promise<string> {
  const code = sanitizeId(inviteCodeRaw.trim().toUpperCase());
  const inviteRef = doc(db, 'householdInvites', code);
  try {
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      throw new Error('Invite code not found. Please check the code and try again.');
    }
    const invite = inviteSnap.data() as HouseholdInvite;
    if (invite.status !== 'active') {
      throw new Error('This invite code has already been used or revoked.');
    }

    const householdRef = doc(db, 'households', invite.householdId);
    const householdSnap = await getDoc(householdRef);
    if (!householdSnap.exists()) {
      throw new Error('The target household no longer exists.');
    }
    const household = householdSnap.data() as Household;
    if (household.memberIds.includes(userId)) {
      return invite.householdId;
    }
    if (household.memberIds.length >= 12) {
      throw new Error('This household has reached the maximum of 12 members.');
    }

    const updatedMembers = [...household.memberIds, userId];
    const batch = writeBatch(db);
    batch.update(householdRef, {
      memberIds: updatedMembers,
      memberCount: updatedMembers.length,
      lastInviteCode: code,
      updatedAt: serverTimestamp(),
    });
    batch.update(inviteRef, {
      status: 'accepted',
      acceptedBy: userId,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'households', invite.householdId, 'members', userId), {
      householdId: invite.householdId,
      userId,
      displayName: (displayName || 'Member').trim().slice(0, 100),
      role: 'member',
      memberIds: updatedMembers,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return invite.householdId;
  } catch (error) {
    if (error instanceof Error && !error.message.includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, `householdInvites/${code}`);
  }
}

export async function syncHouseholdMemberAccess(
  household: Household,
  members: HouseholdMember[],
  expenses: HouseholdExpense[],
  goals: HouseholdGoal[]
): Promise<void> {
  const target = household.memberIds;
  const sig = [...target].sort().join(',');
  const needsSync =
    members.some((m) => [...m.memberIds].sort().join(',') !== sig) ||
    expenses.some((e) => [...e.memberIds].sort().join(',') !== sig) ||
    goals.some((g) => [...g.memberIds].sort().join(',') !== sig);
  if (!needsSync) return;

  const batch = writeBatch(db);
  for (const m of members) {
    if ([...m.memberIds].sort().join(',') !== sig) {
      batch.update(doc(db, 'households', household.id, 'members', m.id), {
        memberIds: target,
        updatedAt: serverTimestamp(),
      });
    }
  }
  for (const e of expenses) {
    if ([...e.memberIds].sort().join(',') !== sig) {
      batch.update(doc(db, 'households', household.id, 'expenses', e.id), {
        memberIds: target,
        updatedAt: serverTimestamp(),
      });
    }
  }
  for (const g of goals) {
    if ([...g.memberIds].sort().join(',') !== sig) {
      batch.update(doc(db, 'households', household.id, 'goals', g.id), {
        memberIds: target,
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

export async function updateHouseholdBudget(
  householdId: string,
  monthlyBudget: number
): Promise<void> {
  const path = `households/${householdId}`;
  try {
    await updateDoc(doc(db, 'households', householdId), {
      monthlyBudget: Math.max(0, Number(monthlyBudget) || 0),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addHouseholdExpense(
  household: Household,
  expense: Omit<HouseholdExpense, 'id' | 'householdId' | 'memberIds' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('hexp');
  const path = `households/${household.id}/expenses/${id}`;
  try {
    await setDoc(doc(db, 'households', household.id, 'expenses', id), {
      householdId: household.id,
      title: expense.title.trim().slice(0, 120),
      category: expense.category.trim().slice(0, 40) || 'Shared Bills',
      amount: Math.max(1, Number(expense.amount) || 1),
      paidByUid: expense.paidByUid,
      paidByName: expense.paidByName.trim().slice(0, 100) || 'Member',
      splitMode: expense.splitMode,
      shares: expense.shares,
      date: /^\d{4}-\d{2}-\d{2}$/.test(expense.date) ? expense.date : new Date().toISOString().slice(0, 10),
      notes: (expense.notes ?? '').slice(0, 240),
      isSharedBill: Boolean(expense.isSharedBill),
      billStatus: expense.billStatus ?? 'pending',
      memberIds: household.memberIds,
      createdBy: expense.createdBy,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleHouseholdBillSettled(
  householdId: string,
  expenseId: string,
  billStatus: 'pending' | 'settled'
): Promise<void> {
  const path = `households/${householdId}/expenses/${expenseId}`;
  try {
    await updateDoc(doc(db, 'households', householdId, 'expenses', expenseId), {
      billStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHouseholdExpense(householdId: string, expenseId: string): Promise<void> {
  const path = `households/${householdId}/expenses/${expenseId}`;
  try {
    await deleteDoc(doc(db, 'households', householdId, 'expenses', expenseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addHouseholdGoal(
  household: Household,
  goal: Omit<HouseholdGoal, 'id' | 'householdId' | 'memberIds' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = generateRecordId('hgol');
  const path = `households/${household.id}/goals/${id}`;
  try {
    await setDoc(doc(db, 'households', household.id, 'goals', id), {
      householdId: household.id,
      title: goal.title.trim().slice(0, 100),
      targetAmount: Math.max(1, Number(goal.targetAmount) || 1000),
      savedAmount: Math.max(0, Number(goal.savedAmount) || 0),
      targetDate: /^\d{4}-\d{2}-\d{2}$/.test(goal.targetDate) ? goal.targetDate : '2027-06-01',
      lastContributorName: (goal.lastContributorName ?? '').slice(0, 100),
      memberIds: household.memberIds,
      createdBy: goal.createdBy,
      status: goal.savedAmount >= goal.targetAmount ? 'completed' : 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function contributeHouseholdGoal(
  householdId: string,
  goal: HouseholdGoal,
  contributionAmount: number,
  contributorName: string
): Promise<void> {
  const path = `households/${householdId}/goals/${goal.id}`;
  try {
    const newSaved = Math.min(goal.targetAmount, Math.max(0, goal.savedAmount + Math.max(0, contributionAmount)));
    await updateDoc(doc(db, 'households', householdId, 'goals', goal.id), {
      savedAmount: newSaved,
      lastContributorName: contributorName.trim().slice(0, 100) || 'Member',
      status: newSaved >= goal.targetAmount ? 'completed' : 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeHouseholdMember(
  household: Household,
  targetMemberUid: string
): Promise<void> {
  if (targetMemberUid === household.ownerId) {
    throw new Error('The household owner cannot be removed.');
  }
  const path = `households/${household.id}`;
  try {
    const nextMembers = household.memberIds.filter((id) => id !== targetMemberUid);
    const nextAdmins = household.adminIds.filter((id) => id !== targetMemberUid);
    const batch = writeBatch(db);
    batch.update(doc(db, 'households', household.id), {
      memberIds: nextMembers,
      adminIds: nextAdmins.length > 0 ? nextAdmins : [household.ownerId],
      memberCount: nextMembers.length,
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'households', household.id, 'members', targetMemberUid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// Monthly Budgets CRUD
function sanitizeCategoryLimits(
  raw: Partial<Record<TransactionCategory, number>>
): Partial<Record<TransactionCategory, number>> {
  const clean: Partial<Record<TransactionCategory, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    const cat = clampCategory(k);
    const num = Number(v);
    if (Number.isFinite(num) && num > 0 && num <= 1_000_000_000) {
      clean[cat] = Math.round(num);
    }
  }
  return clean;
}

export async function createMonthlyBudget(
  userId: string,
  input: {
    period: string;
    overallLimit: number;
    categoryLimits: Partial<Record<TransactionCategory, number>>;
    carryForwardEnabled: boolean;
    carryForwardAmount: number;
    notes?: string;
  }
): Promise<string> {
  const period = input.period.trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) {
    throw new Error('Budget period must be in YYYY-MM format.');
  }
  const overallLimit = Number(input.overallLimit);
  if (!Number.isFinite(overallLimit) || overallLimit <= 0 || overallLimit > 1_000_000_000) {
    throw new Error('Overall monthly budget limit must be greater than 0.');
  }

  const budgetId = sanitizeId(`budget_${period.replace(/[^0-9]/g, '_')}`);
  const path = `users/${userId}/budgets/${budgetId}`;
  const docRef = doc(db, 'users', userId, 'budgets', budgetId);

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      throw new Error(`A budget for ${period} already exists. Please edit the existing budget instead.`);
    }

    await setDoc(docRef, {
      userId,
      period,
      overallLimit: Math.round(overallLimit),
      categoryLimits: sanitizeCategoryLimits(input.categoryLimits),
      carryForwardEnabled: Boolean(input.carryForwardEnabled),
      carryForwardAmount: Math.max(0, Math.round(Number(input.carryForwardAmount) || 0)),
      triggeredAlerts: [],
      notes: (input.notes ?? '').trim().slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return budgetId;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already exists')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMonthlyBudget(
  userId: string,
  budgetId: string,
  updates: {
    overallLimit: number;
    categoryLimits: Partial<Record<TransactionCategory, number>>;
    carryForwardEnabled: boolean;
    carryForwardAmount: number;
    notes?: string;
  }
): Promise<void> {
  const overallLimit = Number(updates.overallLimit);
  if (!Number.isFinite(overallLimit) || overallLimit <= 0 || overallLimit > 1_000_000_000) {
    throw new Error('Overall monthly budget limit must be greater than 0.');
  }
  const path = `users/${userId}/budgets/${budgetId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'budgets', budgetId), {
      overallLimit: Math.round(overallLimit),
      categoryLimits: sanitizeCategoryLimits(updates.categoryLimits),
      carryForwardEnabled: Boolean(updates.carryForwardEnabled),
      carryForwardAmount: Math.max(0, Math.round(Number(updates.carryForwardAmount) || 0)),
      notes: (updates.notes ?? '').trim().slice(0, 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateBudgetTriggeredAlerts(
  userId: string,
  budgetId: string,
  triggeredAlerts: string[]
): Promise<void> {
  const path = `users/${userId}/budgets/${budgetId}`;
  try {
    const clean = Array.from(
      new Set(
        triggeredAlerts
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 80))
      )
    ).slice(-100);
    await updateDoc(doc(db, 'users', userId, 'budgets', budgetId), {
      triggeredAlerts: clean,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMonthlyBudget(userId: string, budgetId: string): Promise<void> {
  const path = `users/${userId}/budgets/${budgetId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'budgets', budgetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// Explicit Demo Dataset Importer (ONLY invoked by explicit user click)
export async function importSampleFinancialDataset(userId: string): Promise<void> {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;

  await updateUserProfile(userId, {
    currency: 'INR',
    monthlyIncome: 70000,
    fixedExpenses: 24000,
    emergencyFund: 120000,
    liabilities: 15000,
    liabilityCount: 1,
    savingsTargetRate: 30,
    onboardingCompleted: true,
  });

  const batch = writeBatch(db);

  const sampleTxs: Array<Omit<Transaction, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = [
    { merchant: 'Salary Credit — TechCorp', amount: 70000, type: 'income', category: 'Salary', date: `${ym}-01`, confidence: 99, source: 'csv', notes: 'Monthly payroll deposit', isRecurring: true },
    { merchant: 'Horizon Apartments Rent', amount: 12050, type: 'expense', category: 'Rent & Bills', date: `${ym}-02`, confidence: 98, source: 'csv', notes: 'Monthly apartment rent & maintenance', isRecurring: true },
    { merchant: 'Swiggy Instamart & Dining', amount: 6450, type: 'expense', category: 'Food & Dining', date: `${ym}-05`, confidence: 94, source: 'sms', notes: 'Food orders & groceries', isRecurring: false },
    { merchant: 'Zomato Gold Orders', amount: 4200, type: 'expense', category: 'Food & Dining', date: `${ym}-11`, confidence: 96, source: 'sms', notes: 'Weekend dining & delivery', isRecurring: false },
    { merchant: 'Blue Tokai Coffee Roasters', amount: 2846, type: 'expense', category: 'Food & Dining', date: `${ym}-15`, confidence: 91, source: 'csv', notes: 'Cafe & snacks', isRecurring: false },
    { merchant: 'Amazon Retail', amount: 4549, type: 'expense', category: 'Shopping', date: `${ym}-09`, confidence: 89, source: 'csv', notes: 'Home desk accessories', isRecurring: false },
    { merchant: 'Myntra Apparel', amount: 2199, type: 'expense', category: 'Shopping', date: `${ym}-14`, confidence: 92, source: 'sms', notes: 'Workwear order', isRecurring: false },
    { merchant: 'Uber & Metro Commute', amount: 4820, type: 'expense', category: 'Travel', date: `${ym}-12`, confidence: 95, source: 'csv', notes: 'Monthly city rides', isRecurring: false },
    { merchant: 'Netflix & Spotify Bundle', amount: 1856, type: 'expense', category: 'Subscriptions', date: `${ym}-06`, confidence: 99, source: 'csv', notes: 'Streaming subscriptions', isRecurring: true },
    { merchant: 'Adobe Creative Cloud', amount: 2000, type: 'expense', category: 'Subscriptions', date: `${ym}-08`, confidence: 97, source: 'csv', notes: 'Annualized software plan', isRecurring: true },
    { merchant: 'Pharmacy & Wellness', amount: 7230, type: 'expense', category: 'Other', date: `${ym}-16`, confidence: 86, source: 'manual', notes: 'Health & miscellaneous', isRecurring: false },
    { merchant: 'Salary Credit — TechCorp', amount: 70000, type: 'income', category: 'Salary', date: `${prevYm}-01`, confidence: 99, source: 'csv', notes: 'Prior month salary', isRecurring: true },
    { merchant: 'Horizon Apartments Rent', amount: 12050, type: 'expense', category: 'Rent & Bills', date: `${prevYm}-02`, confidence: 98, source: 'csv', notes: 'Monthly rent', isRecurring: true },
    { merchant: 'Swiggy & Dining Out', amount: 10850, type: 'expense', category: 'Food & Dining', date: `${prevYm}-12`, confidence: 95, source: 'csv', notes: 'Prior month dining', isRecurring: false },
    { merchant: 'Travel & Fuel', amount: 4600, type: 'expense', category: 'Travel', date: `${prevYm}-18`, confidence: 93, source: 'csv', notes: 'Commute', isRecurring: false },
    { merchant: 'Amazon Shopping', amount: 5200, type: 'expense', category: 'Shopping', date: `${prevYm}-20`, confidence: 90, source: 'csv', notes: 'Electronics', isRecurring: false },
  ];

  for (const tx of sampleTxs) {
    const id = generateRecordId('tx');
    batch.set(doc(db, 'users', userId, 'transactions', id), {
      userId,
      ...tx,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const nextYm = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`;

  const sampleRecurring: Array<Omit<RecurringPayment, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = [
    { name: 'Apartment Rent', kind: 'rent', amount: 12050, previousAmount: 12050, frequency: 'Monthly', nextDate: `${nextYm}-01`, status: 'Fixed', lastUsedDate: `${ym}-02`, priceIncreased: false, potentiallyUnused: false },
    { name: 'SIP / Index Fund EMI', kind: 'emi', amount: 8000, previousAmount: 8000, frequency: 'Monthly', nextDate: `${nextYm}-05`, status: 'Fixed', lastUsedDate: `${ym}-05`, priceIncreased: false, potentiallyUnused: false },
    { name: 'Electricity & Fiber Bill', kind: 'bill', amount: 2450, previousAmount: 2300, frequency: 'Monthly', nextDate: `${nextYm}-03`, status: 'Fixed', lastUsedDate: `${ym}-03`, priceIncreased: true, potentiallyUnused: false },
    { name: 'Netflix', kind: 'subscription', amount: 649, previousAmount: 649, frequency: 'Monthly', nextDate: `${nextYm}-06`, status: 'Active', lastUsedDate: `${ym}-18`, priceIncreased: false, potentiallyUnused: false },
    { name: 'Spotify Premium', kind: 'subscription', amount: 119, previousAmount: 119, frequency: 'Monthly', nextDate: `${nextYm}-10`, status: 'Active', lastUsedDate: `${ym}-19`, priceIncreased: false, potentiallyUnused: false },
    { name: 'Adobe Creative Cloud', kind: 'subscription', amount: 1680, previousAmount: 1500, frequency: 'Yearly', nextDate: `${nextYm}-15`, status: 'Active', lastUsedDate: '2026-08-12', priceIncreased: true, potentiallyUnused: true },
  ];

  for (const r of sampleRecurring) {
    const id = generateRecordId('rec');
    batch.set(doc(db, 'users', userId, 'recurringPayments', id), {
      userId,
      ...r,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleGoals: Array<Omit<FinancialGoal, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = [
    { title: 'Laptop Upgrade', category: 'Tech & Career', targetAmount: 80000, savedAmount: 48000, targetDate: '2027-03-15', monthlyContribution: 6000, status: 'on_track' },
    { title: 'Travel to Goa', category: 'Travel', targetAmount: 25000, savedAmount: 12000, targetDate: '2027-01-20', monthlyContribution: 3500, status: 'on_track' },
    { title: '6-Month Emergency Cushion', category: 'Safety Net', targetAmount: 180000, savedAmount: 120000, targetDate: '2027-08-01', monthlyContribution: 8000, status: 'on_track' },
  ];

  for (const g of sampleGoals) {
    const id = generateRecordId('goal');
    batch.set(doc(db, 'users', userId, 'goals', id), {
      userId,
      ...g,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleRules: Array<Omit<CategoryRule, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = [
    { merchantPattern: 'Swiggy', category: 'Food & Dining' },
    { merchantPattern: 'Amazon', category: 'Shopping' },
    { merchantPattern: 'Uber', category: 'Travel' },
  ];

  for (const rule of sampleRules) {
    const id = sanitizeId(`rule_${rule.merchantPattern.toLowerCase()}`);
    batch.set(doc(db, 'users', userId, 'categoryRules', id), {
      userId,
      ...rule,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const sampleNudges: Array<Omit<SpendingNudge, 'id' | 'userId' | 'createdAt' | 'updatedAt'>> = [
    {
      title: 'Dining Spend Drift',
      category: 'Food & Dining',
      message: 'You have spent ₹13,496 on dining this cycle, 24% above your previous monthly baseline of ₹10,850.',
      severity: 'warning',
      deviationPercent: 24,
      dismissed: false,
      read: false,
      relatedRoute: 'what-if',
    },
    {
      title: 'Adobe Renewal Price Hike',
      category: 'Subscriptions',
      message: 'Adobe Creative Cloud renewal increased by 12% and shows low recent activity.',
      severity: 'warning',
      deviationPercent: 12,
      dismissed: false,
      read: false,
      relatedRoute: 'subscriptions',
    },
    {
      title: 'Housing & Utilities On Track',
      category: 'Rent & Bills',
      message: 'Your fixed housing and utility payments remain well within your planned monthly budget.',
      severity: 'positive',
      deviationPercent: 0,
      dismissed: false,
      read: true,
      relatedRoute: 'transactions',
    },
  ];

  for (const n of sampleNudges) {
    const id = generateRecordId('ndg');
    batch.set(doc(db, 'users', userId, 'nudges', id), {
      userId,
      ...n,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const snapId = generateRecordId('snap');
  batch.set(doc(db, 'users', userId, 'profileHistory', snapId), {
    userId,
    label: 'Initial Sample Twin Snapshot',
    monthlyIncome: 70000,
    monthlyExpenses: 48200,
    savingsRate: 31,
    healthScore: 78,
    netBalance: 142500,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const prevBudgetId = sanitizeId(`budget_${prevYm.replace(/[^0-9]/g, '_')}`);
  batch.set(doc(db, 'users', userId, 'budgets', prevBudgetId), {
    userId,
    period: prevYm,
    overallLimit: 40000,
    categoryLimits: {
      'Rent & Bills': 13000,
      'Food & Dining': 10000,
      Shopping: 6000,
      Travel: 5000,
    },
    carryForwardEnabled: false,
    carryForwardAmount: 0,
    triggeredAlerts: [],
    notes: 'Previous month baseline budget',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const currentBudgetId = sanitizeId(`budget_${ym.replace(/[^0-9]/g, '_')}`);
  batch.set(doc(db, 'users', userId, 'budgets', currentBudgetId), {
    userId,
    period: ym,
    overallLimit: 46000,
    categoryLimits: {
      'Rent & Bills': 13000,
      'Food & Dining': 12000,
      Shopping: 7000,
      Travel: 5500,
      Subscriptions: 4000,
    },
    carryForwardEnabled: true,
    carryForwardAmount: 7300,
    triggeredAlerts: [],
    notes: 'Current monthly spending budget with carry-forward enabled',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}
