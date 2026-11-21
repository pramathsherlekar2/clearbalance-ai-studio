import { AnomalyType, CurrencyCode, FinancialAnomaly, Transaction } from '../types/finance';
import { formatCurrency } from './formatters';
import { normalizeMerchantSignature } from './statementParser';

export type AnomalyCandidate = Omit<FinancialAnomaly, 'id' | 'userId' | 'createdAt' | 'updatedAt'>;

function daysBetweenIso(d1: string, d2: string): number {
  const t1 = new Date(`${d1}T00:00:00`).getTime();
  const t2 = new Date(`${d2}T00:00:00`).getTime();
  if (Number.isNaN(t1) || Number.isNaN(t2)) return 999;
  return Math.abs(t1 - t2) / (1000 * 60 * 60 * 24);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function buildAnomalyDedupKey(transactionId: string, anomalyType: AnomalyType): string {
  return `${transactionId}|${anomalyType}`;
}

/**
 * Deterministic statistical anomaly detector operating strictly on the user's real ledger.
 * Zero mock data; only emits findings supported by transaction history math.
 */
export function detectFinancialAnomalies(
  transactions: Transaction[],
  existingAnomalies: FinancialAnomaly[],
  currency: CurrencyCode = 'INR'
): AnomalyCandidate[] {
  const expenses = transactions.filter((t) => t.type === 'expense' && t.amount > 0);
  if (expenses.length < 3) return [];

  const existingKeys = new Set(
    existingAnomalies.map((a) => buildAnomalyDedupKey(a.transactionId, a.anomalyType))
  );
  const candidates: AnomalyCandidate[] = [];
  const emittedKeys = new Set<string>();

  const addCandidate = (candidate: AnomalyCandidate) => {
    const key = buildAnomalyDedupKey(candidate.transactionId, candidate.anomalyType);
    if (existingKeys.has(key) || emittedKeys.has(key)) return;
    emittedKeys.add(key);
    candidates.push(candidate);
  };

  const overallAmounts = expenses.map((t) => t.amount);
  const overallMedian = Math.max(500, median(overallAmounts));

  // Group by category
  const byCategory = new Map<string, Transaction[]>();
  const merchantFrequency = new Map<string, number>();
  for (const tx of expenses) {
    const catList = byCategory.get(tx.category) ?? [];
    catList.push(tx);
    byCategory.set(tx.category, catList);

    const sig = normalizeMerchantSignature(tx.merchant);
    merchantFrequency.set(sig, (merchantFrequency.get(sig) ?? 0) + 1);
  }

  // 1. Unusually Large Transaction relative to category & overall baseline
  for (const tx of expenses) {
    if (tx.category === 'Rent & Bills') continue; // Rent/EMI naturally larger fixed obligations
    const catList = byCategory.get(tx.category) ?? [];
    const peerAmounts = catList.filter((c) => c.id !== tx.id).map((c) => c.amount);
    const baseline = peerAmounts.length >= 2
      ? peerAmounts.reduce((s, a) => s + a, 0) / peerAmounts.length
      : overallMedian;

    if (tx.amount >= baseline * 2.25 && tx.amount >= Math.max(2000, overallMedian * 2.2)) {
      const ratio = Number((tx.amount / Math.max(1, baseline)).toFixed(1));
      addCandidate({
        transactionId: tx.id,
        title: `Unusually large ${tx.category} spend`,
        category: tx.category,
        merchant: tx.merchant,
        amount: tx.amount,
        date: tx.date,
        anomalyType: 'large_amount',
        severity: ratio >= 3.5 ? 'high' : 'medium',
        reason: `${tx.merchant} (${formatCurrency(tx.amount, currency)}) is ${ratio}x your typical ${tx.category} spend (~${formatCurrency(baseline, currency)}).`,
        aiExplanation: '',
        status: 'pending',
      });
    }
  }

  // 2. Duplicate / Double Charge within 72 hours (same merchant signature & exact amount)
  const sortedAsc = [...expenses].sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < sortedAsc.length; i++) {
    const curr = sortedAsc[i];
    const sigCurr = normalizeMerchantSignature(curr.merchant);
    if (!sigCurr) continue;

    for (let j = i - 1; j >= 0; j--) {
      const prev = sortedAsc[j];
      const gap = daysBetweenIso(curr.date, prev.date);
      if (gap > 3) break;
      const sigPrev = normalizeMerchantSignature(prev.merchant);
      if (sigPrev === sigCurr && Math.abs(curr.amount - prev.amount) < 0.01) {
        addCandidate({
          transactionId: curr.id,
          title: `Possible duplicate charge: ${curr.merchant}`,
          category: curr.category,
          merchant: curr.merchant,
          amount: curr.amount,
          date: curr.date,
          anomalyType: 'duplicate_charge',
          severity: 'high',
          reason: `Identical amount (${formatCurrency(curr.amount, currency)}) charged at "${curr.merchant}" on ${prev.date} and ${curr.date} (${Math.round(gap)} day(s) apart).`,
          aiExplanation: '',
          status: 'pending',
        });
        break;
      }
    }
  }

  // 3. Unusual First-Time High-Value Merchant
  for (const tx of expenses) {
    if (tx.category === 'Rent & Bills' || tx.isRecurring) continue;
    const sig = normalizeMerchantSignature(tx.merchant);
    const freq = merchantFrequency.get(sig) ?? 1;
    if (freq === 1 && tx.amount >= Math.max(3500, overallMedian * 2.5)) {
      addCandidate({
        transactionId: tx.id,
        title: `First-time high-value merchant: ${tx.merchant}`,
        category: tx.category,
        merchant: tx.merchant,
        amount: tx.amount,
        date: tx.date,
        anomalyType: 'unusual_merchant',
        severity: tx.amount >= overallMedian * 4 ? 'high' : 'medium',
        reason: `No prior history with "${tx.merchant}", yet single charge of ${formatCurrency(tx.amount, currency)} is significantly above your typical transaction (${formatCurrency(overallMedian, currency)}).`,
        aiExplanation: '',
        status: 'pending',
      });
    }
  }

  // 4. Category Monthly Spike (>= 35% above prior monthly average for that category)
  const monthsDesc = Array.from(new Set(expenses.map((t) => t.date.slice(0, 7)))).sort().reverse();
  if (monthsDesc.length >= 2) {
    const latestMonth = monthsDesc[0];
    const priorMonths = monthsDesc.slice(1);

    for (const [cat, catTxs] of byCategory.entries()) {
      const latestTxs = catTxs.filter((t) => t.date.startsWith(latestMonth));
      const latestSum = latestTxs.reduce((s, t) => s + t.amount, 0);
      if (latestSum <= 0) continue;

      const priorMonthSums = priorMonths
        .map((m) => catTxs.filter((t) => t.date.startsWith(m)).reduce((s, t) => s + t.amount, 0))
        .filter((v) => v > 0);
      if (priorMonthSums.length === 0) continue;

      const avgPrior = priorMonthSums.reduce((s, v) => s + v, 0) / priorMonthSums.length;
      const spikePct = ((latestSum - avgPrior) / avgPrior) * 100;
      if (spikePct >= 35 && latestSum - avgPrior >= 2000) {
        const anchorTx = [...latestTxs].sort((a, b) => b.amount - a.amount)[0];
        addCandidate({
          transactionId: anchorTx.id,
          title: `${cat} monthly spend spiked +${Math.round(spikePct)}%`,
          category: cat,
          merchant: anchorTx.merchant,
          amount: latestSum,
          date: anchorTx.date,
          anomalyType: 'category_spike',
          severity: spikePct >= 75 ? 'high' : 'medium',
          reason: `${cat} reached ${formatCurrency(latestSum, currency)} in ${latestMonth} vs prior monthly average of ${formatCurrency(avgPrior, currency)}.`,
          aiExplanation: '',
          status: 'pending',
        });
      }
    }
  }

  // 5. Pattern Shift: Multiple same-day charges or sudden discretionary burst
  const byDateAndCat = new Map<string, Transaction[]>();
  for (const tx of expenses) {
    if (tx.category === 'Rent & Bills') continue;
    const key = `${tx.date}|${tx.category}`;
    const arr = byDateAndCat.get(key) ?? [];
    arr.push(tx);
    byDateAndCat.set(key, arr);
  }
  for (const [, dayTxs] of byDateAndCat.entries()) {
    if (dayTxs.length >= 3) {
      const dayTotal = dayTxs.reduce((s, t) => s + t.amount, 0);
      if (dayTotal >= overallMedian * 2.5) {
        const biggest = [...dayTxs].sort((a, b) => b.amount - a.amount)[0];
        addCandidate({
          transactionId: biggest.id,
          title: `Unusual multi-charge burst in ${biggest.category}`,
          category: biggest.category,
          merchant: `${dayTxs.length} entries (${biggest.merchant})`,
          amount: dayTotal,
          date: biggest.date,
          anomalyType: 'pattern_shift',
          severity: 'low',
          reason: `${dayTxs.length} separate ${biggest.category} charges totaling ${formatCurrency(dayTotal, currency)} posted on ${biggest.date}.`,
          aiExplanation: '',
          status: 'pending',
        });
      }
    }
  }

  return candidates.sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2 };
    return rank[a.severity] - rank[b.severity];
  });
}
