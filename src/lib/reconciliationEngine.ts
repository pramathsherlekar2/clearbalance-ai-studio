import { Transaction } from '../types/finance';
import { ParsedStatementRow, StatementSummaryMetadata, normalizeMerchantSignature } from './statementParser';

export type ReconciliationMatchStatus =
  | 'matched'
  | 'missing_in_ledger'
  | 'duplicate_in_ledger'
  | 'amount_discrepancy'
  | 'date_mismatch'
  | 'type_mismatch';

export interface ReconciliationItem {
  id: string;
  status: ReconciliationMatchStatus;
  statementRow: ParsedStatementRow;
  ledgerMatches: Transaction[];
  note: string;
  daysDelta?: number;
  amountDelta?: number;
}

export interface ReconciliationBalanceSummary {
  hasMetadata: boolean;
  statementPeriod: string;
  openingBalance: number;
  closingBalance: number;
  statementCredits: number;
  statementDebits: number;
  computedClosingBalance: number;
  closingBalanceDelta: number;
  ledgerCreditsInWindow: number;
  ledgerDebitsInWindow: number;
}

export interface ReconciliationReport {
  items: ReconciliationItem[];
  matched: ReconciliationItem[];
  missingInLedger: ReconciliationItem[];
  duplicatesInLedger: ReconciliationItem[];
  amountDiscrepancies: ReconciliationItem[];
  dateMismatches: ReconciliationItem[];
  typeMismatches: ReconciliationItem[];
  extraLedgerEntries: Transaction[];
  balanceSummary: ReconciliationBalanceSummary;
}

function parseIsoMs(iso: string): number {
  const ms = new Date(`${iso}T00:00:00Z`).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function dayDiff(aIso: string, bIso: string): number {
  return Math.round(Math.abs(parseIsoMs(aIso) - parseIsoMs(bIso)) / (1000 * 60 * 60 * 24));
}

function merchantSimilarityScore(a: string, b: string): number {
  const na = normalizeMerchantSignature(a);
  const nb = normalizeMerchantSignature(b);
  if (!na || !nb) return 0;
  if (na === nb || na.includes(nb) || nb.includes(na)) return 1;
  const tokA = na.split(' ').filter((w) => w.length > 2);
  const tokB = new Set(nb.split(' ').filter((w) => w.length > 2));
  if (tokA.length === 0 || tokB.size === 0) return 0;
  const overlap = tokA.filter((t) => tokB.has(t)).length;
  return overlap / Math.max(tokA.length, tokB.size);
}

/**
 * Deterministic Statement Reconciliation Engine.
 * Compares extracted statement rows against ClearBalance Firestore transactions
 * using exact reference matching, exact date+amount+merchant matching,
 * and ±3-day fuzzy date / tolerance checks without auto-modifying any records.
 */
export function reconcileStatementAgainstLedger(
  statementRows: ParsedStatementRow[],
  ledgerTransactions: Transaction[],
  metadata?: StatementSummaryMetadata
): ReconciliationReport {
  const usedLedgerIds = new Set<string>();
  const items: ReconciliationItem[] = [];

  const dates = statementRows.map((r) => r.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const minDate = dates[0] ?? '';
  const maxDate = dates[dates.length - 1] ?? '';

  statementRows.forEach((row, index) => {
    const id = `rec_item_${index}_${row.date}`;

    // 1. Check exact reference match first (if non-empty)
    if (row.reference && row.reference.trim().length >= 4) {
      const refLower = row.reference.trim().toLowerCase();
      const refMatches = ledgerTransactions.filter(
        (tx) => tx.reference && tx.reference.trim().toLowerCase() === refLower
      );
      if (refMatches.length > 1) {
        refMatches.forEach((m) => usedLedgerIds.add(m.id));
        items.push({
          id,
          status: 'duplicate_in_ledger',
          statementRow: row,
          ledgerMatches: refMatches,
          note: `Reference "${row.reference}" appears ${refMatches.length} times in your ledger.`,
        });
        return;
      }
      if (refMatches.length === 1) {
        const match = refMatches[0];
        usedLedgerIds.add(match.id);
        if (match.type !== row.type) {
          items.push({
            id,
            status: 'type_mismatch',
            statementRow: row,
            ledgerMatches: [match],
            note: `Matched by ref ${row.reference}, but statement is ${row.type} while ledger is ${match.type}.`,
          });
          return;
        }
        const amtDelta = Number((row.amount - match.amount).toFixed(2));
        if (Math.abs(amtDelta) > 0.5) {
          items.push({
            id,
            status: 'amount_discrepancy',
            statementRow: row,
            ledgerMatches: [match],
            amountDelta: amtDelta,
            note: `Ref match has amount difference of ${amtDelta > 0 ? '+' : ''}${amtDelta.toFixed(2)}.`,
          });
          return;
        }
        const dDiff = dayDiff(row.date, match.date);
        if (dDiff > 0) {
          items.push({
            id,
            status: 'date_mismatch',
            statementRow: row,
            ledgerMatches: [match],
            daysDelta: dDiff,
            note: `Ref match differs by ${dDiff} day(s) (${match.date} vs ${row.date}).`,
          });
          return;
        }
        items.push({
          id,
          status: 'matched',
          statementRow: row,
          ledgerMatches: [match],
          note: `Exact match via reference ${row.reference}.`,
        });
        return;
      }
    }

    // 2. Exact date + amount (±0.5) + merchant similarity
    const exactCandidates = ledgerTransactions.filter((tx) => {
      if (tx.date !== row.date) return false;
      if (Math.abs(tx.amount - row.amount) > 0.5) return false;
      return merchantSimilarityScore(tx.merchant, row.merchant) >= 0.4;
    });

    if (exactCandidates.length > 1) {
      exactCandidates.forEach((m) => usedLedgerIds.add(m.id));
      items.push({
        id,
        status: 'duplicate_in_ledger',
        statementRow: row,
        ledgerMatches: exactCandidates,
        note: `${exactCandidates.length} matching entries exist on ${row.date} in your ledger.`,
      });
      return;
    }

    if (exactCandidates.length === 1) {
      const match = exactCandidates[0];
      usedLedgerIds.add(match.id);
      if (match.type !== row.type) {
        items.push({
          id,
          status: 'type_mismatch',
          statementRow: row,
          ledgerMatches: [match],
          note: `Entry on ${row.date} has opposite type (${match.type} in ledger vs ${row.type} in statement).`,
        });
        return;
      }
      items.push({
        id,
        status: 'matched',
        statementRow: row,
        ledgerMatches: [match],
        note: 'Exact date, amount, and merchant match.',
      });
      return;
    }

    // 3. Date mismatch: same amount (±0.5) + similar merchant within ±3 days
    const dateShiftCandidate = ledgerTransactions.find((tx) => {
      if (usedLedgerIds.has(tx.id)) return false;
      const dDiff = dayDiff(tx.date, row.date);
      if (dDiff === 0 || dDiff > 3) return false;
      if (Math.abs(tx.amount - row.amount) > 0.5) return false;
      return merchantSimilarityScore(tx.merchant, row.merchant) >= 0.45;
    });

    if (dateShiftCandidate) {
      usedLedgerIds.add(dateShiftCandidate.id);
      const dDiff = dayDiff(dateShiftCandidate.date, row.date);
      items.push({
        id,
        status: 'date_mismatch',
        statementRow: row,
        ledgerMatches: [dateShiftCandidate],
        daysDelta: dDiff,
        note: `Matching amount & merchant recorded ${dDiff} day(s) apart (${dateShiftCandidate.date}).`,
      });
      return;
    }

    // 4. Amount discrepancy: same date (or ±1 day) + strong merchant match
    const amtDiscrepancyCandidate = ledgerTransactions.find((tx) => {
      if (usedLedgerIds.has(tx.id)) return false;
      if (dayDiff(tx.date, row.date) > 1) return false;
      return merchantSimilarityScore(tx.merchant, row.merchant) >= 0.65 && Math.abs(tx.amount - row.amount) > 0.5;
    });

    if (amtDiscrepancyCandidate) {
      usedLedgerIds.add(amtDiscrepancyCandidate.id);
      const amtDelta = Number((row.amount - amtDiscrepancyCandidate.amount).toFixed(2));
      items.push({
        id,
        status: 'amount_discrepancy',
        statementRow: row,
        ledgerMatches: [amtDiscrepancyCandidate],
        amountDelta: amtDelta,
        note: `Ledger has ${amtDiscrepancyCandidate.amount} vs statement ${row.amount}.`,
      });
      return;
    }

    // 5. Missing in ledger
    items.push({
      id,
      status: 'missing_in_ledger',
      statementRow: row,
      ledgerMatches: [],
      note: 'Present on statement but not found in your ClearBalance ledger.',
    });
  });

  // Extra ledger entries inside the statement date range that didn't match any statement row
  const extraLedgerEntries =
    minDate && maxDate
      ? ledgerTransactions.filter(
          (tx) => !usedLedgerIds.has(tx.id) && tx.date >= minDate && tx.date <= maxDate
        )
      : [];

  const statementCredits = Number(
    statementRows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0).toFixed(2)
  );
  const statementDebits = Number(
    statementRows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0).toFixed(2)
  );

  const windowLedger = minDate && maxDate
    ? ledgerTransactions.filter((tx) => tx.date >= minDate && tx.date <= maxDate)
    : ledgerTransactions;

  const ledgerCreditsInWindow = Number(
    windowLedger.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0).toFixed(2)
  );
  const ledgerDebitsInWindow = Number(
    windowLedger.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0).toFixed(2)
  );

  const openingBalance = metadata?.openingBalance ?? 0;
  const closingBalance = metadata?.closingBalance ?? 0;
  const hasMetadata = Boolean(
    metadata && (metadata.openingBalance !== undefined || metadata.closingBalance !== undefined)
  );
  const computedClosingBalance = Number((openingBalance + statementCredits - statementDebits).toFixed(2));
  const closingBalanceDelta = hasMetadata && metadata?.closingBalance !== undefined
    ? Number((computedClosingBalance - closingBalance).toFixed(2))
    : 0;

  return {
    items,
    matched: items.filter((i) => i.status === 'matched'),
    missingInLedger: items.filter((i) => i.status === 'missing_in_ledger'),
    duplicatesInLedger: items.filter((i) => i.status === 'duplicate_in_ledger'),
    amountDiscrepancies: items.filter((i) => i.status === 'amount_discrepancy'),
    dateMismatches: items.filter((i) => i.status === 'date_mismatch'),
    typeMismatches: items.filter((i) => i.status === 'type_mismatch'),
    extraLedgerEntries,
    balanceSummary: {
      hasMetadata,
      statementPeriod: metadata?.statementPeriod || (minDate && maxDate ? `${minDate} to ${maxDate}` : 'Uploaded Period'),
      openingBalance,
      closingBalance,
      statementCredits,
      statementDebits,
      computedClosingBalance,
      closingBalanceDelta,
      ledgerCreditsInWindow,
      ledgerDebitsInWindow,
    },
  };
}
