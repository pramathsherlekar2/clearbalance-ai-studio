import { CategoryRule, TransactionCategory, TRANSACTION_CATEGORIES } from '../types/finance';

export interface ParsedStatementRow {
  merchant: string;
  date: string; // YYYY-MM-DD
  amount: number;
  type: 'income' | 'expense';
  category: TransactionCategory;
  confidence: number;
  isRecurring: boolean;
  notes: string;
  reference?: string;
}

export interface StatementDocumentAnalysis {
  isFinancialDocument: boolean;
  rejectionReason?: string;
  rows: ParsedStatementRow[];
}

const MONTH_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

export function normalizeMerchantSignature(merchant: string): string {
  return merchant
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDuplicateSignature(date: string, amount: number, merchant: string): string {
  return `${date}|${Math.round(Math.abs(amount) * 100)}|${normalizeMerchantSignature(merchant)}`;
}

export function normalizeDateString(raw: string): string | null {
  const s = raw.trim().replace(/['"]/g, '');
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) {
    const [, y, mo, d] = m;
    const month = Number(mo);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // DD-MMM-YYYY or DD MMM YY or DD-MMM-YY
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]*(\d{2,4})/);
  if (m) {
    const [, d, monStr, yRaw] = m;
    const mon = MONTH_MAP[monStr.toLowerCase()];
    if (mon) {
      const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
      const day = Number(d);
      if (day >= 1 && day <= 31) {
        return `${year}-${mon}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY or MM/DD/YYYY (prefer DD/MM when standard bank DD-MM)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const [, aStr, bStr, yRaw] = m;
    const a = Number(aStr);
    const b = Number(bStr);
    const year = yRaw.length === 2 ? `20${yRaw}` : yRaw;
    if (b >= 1 && b <= 12 && a >= 1 && a <= 31) {
      return `${year}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
    }
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      return `${year}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    }
  }

  return null;
}

export function cleanNumericAmount(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw
    .replace(/[₹$€£,\s]/g, '')
    .replace(/\(([\d.]+)\)/, '-$1')
    .replace(/(cr|dr)$/i, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function classifyMerchantDeterministic(
  merchant: string,
  txType: 'income' | 'expense',
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): { category: TransactionCategory; confidence: number; isRecurring: boolean } {
  const lower = merchant.toLowerCase();

  for (const rule of learnedRules) {
    if (rule.merchantPattern && lower.includes(rule.merchantPattern.toLowerCase())) {
      return {
        category: TRANSACTION_CATEGORIES.includes(rule.category) ? rule.category : 'Other',
        confidence: 99,
        isRecurring:
          rule.category === 'Rent & Bills' ||
          rule.category === 'Subscriptions' ||
          rule.category === 'Salary',
      };
    }
  }

  if (txType === 'income') {
    if (/salary|payroll|stipend|wages|techcorp|infosys|tcs|wipro|paycheck/i.test(lower)) {
      return { category: 'Salary', confidence: 97, isRecurring: true };
    }
    if (/dividend|interest|mutual\s*fund|zerodha|groww|sip\s*redeem/i.test(lower)) {
      return { category: 'Investments', confidence: 93, isRecurring: false };
    }
    return { category: 'Salary', confidence: 84, isRecurring: false };
  }

  if (/swiggy|zomato|ubereats|doordash|starbucks|blue tokai|cafe|coffee|bakery|restaurant|dining|blinkit|zepto|instamart|bigbasket|grocer|mcdonald|kfc|domino/i.test(lower)) {
    return { category: 'Food & Dining', confidence: 95, isRecurring: false };
  }
  if (/rent|landlord|apartment|housing|electricity|bescom|water\s*bill|broadband|airtel|jiofiber|act\s*fibernet|gas\s*bill|emi|loan|mortgage|insurance|maintenance/i.test(lower)) {
    return { category: 'Rent & Bills', confidence: 96, isRecurring: true };
  }
  if (/netflix|spotify|adobe|youtube\s*premium|icloud|amazon\s*prime|hotstar|apple\s*one|chatgpt|notion|figma|gym|membership/i.test(lower)) {
    return { category: 'Subscriptions', confidence: 97, isRecurring: true };
  }
  if (/uber|ola|rapido|indigo|air\s*india|vistara|irctc|metro|petrol|diesel|shell|hpcl|bpcl|fastag|flight|hotel|makemytrip|airbnb/i.test(lower)) {
    return { category: 'Travel', confidence: 94, isRecurring: false };
  }
  if (/amazon|flipkart|myntra|ajio|nykaa|decathlon|ikea|croma|apple\s*store|mall|retail|zara|uniqlo/i.test(lower)) {
    return { category: 'Shopping', confidence: 92, isRecurring: false };
  }
  if (/sip|zerodha|groww|kite|coin|nps|ppf|mutual\s*fund|etf|stock/i.test(lower)) {
    return { category: 'Investments', confidence: 94, isRecurring: true };
  }

  return { category: 'Other', confidence: 76, isRecurring: false };
}

function splitCsvRow(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function analyzeCsvDocument(
  rawText: string,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): StatementDocumentAnalysis {
  const cleanText = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleanText) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'The uploaded CSV file is empty.',
      rows: [],
    };
  }

  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No transaction table found. A valid CSV requires a header row and transaction rows.',
      rows: [],
    };
  }

  // Detect delimiter from first 5 lines
  const sample = lines.slice(0, 5).join('\n');
  const commaCount = (sample.match(/,/g) || []).length;
  const semiCount = (sample.match(/;/g) || []).length;
  const tabCount = (sample.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount > semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  // Find header line within first 15 rows
  let headerIdx = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(15, lines.length); i++) {
    const cols = splitCsvRow(lines[i], delimiter).map((c) => c.toLowerCase());
    if (cols.length < 2) continue;
    const hasDate = cols.some((c) => /\b(date|txn.*date|posted|value\s*dt)\b/.test(c));
    const hasDesc = cols.some((c) => /merchant|desc|narration|particular|details|payee|memo|remark|title/.test(c));
    const hasAmt = cols.some((c) => /amount|debit|credit|withdrawal|deposit|value|\bdr\b|\bcr\b/.test(c));
    if (hasDate && (hasDesc || hasAmt)) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }

  if (headerIdx === -1) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No transaction table found. Expected header columns such as Date, Description/Merchant, and Amount/Debit/Credit.',
      rows: [],
    };
  }

  const dateCol = headers.findIndex((c) => /date|txn.*date|posted|value\s*dt/.test(c));
  const merchantCol = headers.findIndex((c) => /merchant|payee|title/.test(c));
  const descCol = merchantCol >= 0 ? merchantCol : headers.findIndex((c) => /desc|narration|particular|details|memo|remark/.test(c));
  const amountCol = headers.findIndex((c) => /^amount|txn\s*amount|transaction\s*amount|value$/.test(c));
  const debitCol = headers.findIndex((c) => /debit|withdrawal|dr\b|outflow/.test(c));
  const creditCol = headers.findIndex((c) => /credit|deposit|cr\b|inflow/.test(c));
  const typeCol = headers.findIndex((c) => /^type$|dr\/?cr|cr\/?dr|indicator/.test(c));
  const catCol = headers.findIndex((c) => /category/.test(c));
  const notesCol = headers.findIndex((c) => /note|memo|remark/.test(c));
  const refCol = headers.findIndex((c) => /ref|utr|upi|txn\s*id|chq|cheque|reference/.test(c));

  if (dateCol < 0 || (amountCol < 0 && debitCol < 0 && creditCol < 0)) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'Missing financial ledger columns (Date and Amount/Debit/Credit).',
      rows: [],
    };
  }

  const parsed: ParsedStatementRow[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i], delimiter);
    if (cols.length < 2) continue;

    const rawDate = cols[dateCol] ?? '';
    const date = normalizeDateString(rawDate);
    if (!date) continue;

    let amount = 0;
    let txType: 'income' | 'expense' = 'expense';

    if (debitCol >= 0 || creditCol >= 0) {
      const debitVal = debitCol >= 0 ? Math.abs(cleanNumericAmount(cols[debitCol] ?? '')) : 0;
      const creditVal = creditCol >= 0 ? Math.abs(cleanNumericAmount(cols[creditCol] ?? '')) : 0;
      if (creditVal > 0 && debitVal === 0) {
        amount = creditVal;
        txType = 'income';
      } else if (debitVal > 0) {
        amount = debitVal;
        txType = 'expense';
      }
    }

    if (amount === 0 && amountCol >= 0) {
      const rawAmtStr = cols[amountCol] ?? '';
      const rawVal = cleanNumericAmount(rawAmtStr);
      if (rawVal === 0) continue;
      amount = Math.abs(rawVal);

      const typeHint = (typeCol >= 0 ? cols[typeCol] : rawAmtStr).toLowerCase();
      if (/cr|credit|income|deposit|\+/.test(typeHint) || (rawVal > 0 && /income|salary|credit/.test((cols[descCol] ?? '').toLowerCase()))) {
        if (/dr|debit|expense|withdrawal|-/.test(typeHint) || rawVal < 0) {
          txType = 'expense';
        } else if (/cr|credit|income|deposit/.test(typeHint)) {
          txType = 'income';
        } else {
          txType = rawVal < 0 ? 'expense' : /salary|payroll|refund|dividend|interest/.test((cols[descCol] ?? '').toLowerCase()) ? 'income' : 'expense';
        }
      } else {
        txType = rawVal < 0 ? 'expense' : typeHint.includes('income') ? 'income' : 'expense';
      }
    }

    if (amount <= 0 || !Number.isFinite(amount)) continue;

    const rawMerchant = (descCol >= 0 ? cols[descCol] : cols.find((c, idx) => idx !== dateCol && c.length > 2)) ?? 'Bank Entry';
    const merchant = rawMerchant.replace(/\s+/g, ' ').trim().slice(0, 120) || 'Bank Entry';

    const ruleMatched = classifyMerchantDeterministic(merchant, txType, learnedRules);
    let category = ruleMatched.category;
    if (catCol >= 0 && cols[catCol]) {
      const exactCat = TRANSACTION_CATEGORIES.find((c) => c.toLowerCase() === cols[catCol].toLowerCase());
      if (exactCat && ruleMatched.confidence < 99) {
        category = exactCat;
      }
    }

    const refValue = refCol >= 0 && cols[refCol] ? cols[refCol].trim().slice(0, 80) : '';

    parsed.push({
      merchant,
      date,
      amount: Number(amount.toFixed(2)),
      type: txType,
      category,
      confidence: ruleMatched.confidence,
      isRecurring: ruleMatched.isRecurring,
      notes: (notesCol >= 0 && notesCol !== descCol ? cols[notesCol] : `CSV import (${rawDate})`).slice(0, 300),
      ...(refValue ? { reference: refValue } : {}),
    });
  }

  if (parsed.length === 0) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No valid debit or credit records detected inside the CSV file.',
      rows: [],
    };
  }

  return {
    isFinancialDocument: true,
    rows: parsed,
  };
}

export function parseCsvDeterministic(
  rawText: string,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): ParsedStatementRow[] {
  return analyzeCsvDocument(rawText, learnedRules).rows;
}

const BANKING_ACTION_REGEX =
  /\b(debited|credited|spent|paid|withdrawn|received|deposited|a\/c|acct|account|card|upi|neft|imps|rtgs|txn|ref|salary|refund|bill|emi|transfer|pos|purchase)\b/i;

export function analyzeSmsDocument(
  rawText: string,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): StatementDocumentAnalysis {
  const clean = rawText.trim();
  if (!clean) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No SMS or bank alert text provided.',
      rows: [],
    };
  }

  const lines = clean
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 10);

  const parsed: ParsedStatementRow[] = [];
  const todayIso = new Date().toISOString().slice(0, 10);

  for (const line of lines) {
    // Must contain real banking/financial transaction action context, not random numbers/dates
    if (!BANKING_ACTION_REGEX.test(line)) {
      continue;
    }

    // Extract currency amount
    const amtMatch = line.match(/(?:INR|Rs\.?|USD|EUR|GBP|[₹$€£])\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (!amtMatch) continue;
    const amount = cleanNumericAmount(amtMatch[1]);
    if (amount <= 0) continue;

    // Determine income vs expense
    const isCredit =
      /\b(credited|received|deposited|salary\s*credit|refunded|cashback)\b/i.test(line) &&
      !/\bdebited\b/i.test(line);
    const txType: 'income' | 'expense' = isCredit ? 'income' : 'expense';

    // Extract date
    let isoDate = todayIso;
    const dateMatch =
      line.match(/(\d{4}[-/]\d{1,2}[-/]\d{1,2})/) ||
      line.match(/(\d{1,2}[-\s/][A-Za-z]{3,9}[-\s/,]*\d{2,4})/) ||
      line.match(/(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})/);
    if (dateMatch) {
      isoDate = normalizeDateString(dateMatch[1]) ?? todayIso;
    }

    // Extract reference number if present
    const refMatch = line.match(/(?:ref(?:\s*no\.?|\s*#|:)?|utr(?:\s*no\.?|:)?|upi\s*id:?)\s*([A-Za-z0-9_-]{5,32})/i);
    const refValue = refMatch?.[1]?.trim();

    // Extract merchant
    let merchant = '';
    const m1 = line.match(
      /\b(?:at|to|for|from|via|towards|info[:\s]+)\s+([A-Za-z0-9][A-Za-z0-9\s&._-]{1,50}?)(?=\s+(?:on|via|ref|utr|upi|avl|bal|if\s+not|\.|,|$))/i
    );
    if (m1?.[1]) {
      merchant = m1[1].trim();
    } else if (isCredit && /salary/i.test(line)) {
      merchant = 'Salary Credit';
    } else {
      merchant = line
        .replace(/(?:INR|Rs\.?|USD|EUR|GBP|[₹$€£])\s*[\d,.]+/gi, '')
        .replace(/A\/c\s*[X*\d]+|Card\s*[X*\d]+/gi, '')
        .replace(/\b(debited|credited|spent|paid|from|on|for|at|via|withdrawn|towards)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60);
    }

    if (!merchant || merchant.length < 2) {
      merchant = isCredit ? 'Bank Credit Alert' : 'Card / UPI Debit';
    }

    const classified = classifyMerchantDeterministic(merchant, txType, learnedRules);
    parsed.push({
      merchant: merchant.slice(0, 120),
      date: isoDate,
      amount: Number(amount.toFixed(2)),
      type: txType,
      category: classified.category,
      confidence: classified.confidence,
      isRecurring: classified.isRecurring,
      notes: line.slice(0, 140),
      ...(refValue ? { reference: refValue } : {}),
    });
  }

  if (parsed.length === 0) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No valid debit or credit transaction alerts detected in this text.',
      rows: [],
    };
  }

  return {
    isFinancialDocument: true,
    rows: parsed,
  };
}

export function parseSmsDeterministic(
  rawText: string,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): ParsedStatementRow[] {
  return analyzeSmsDocument(rawText, learnedRules).rows;
}

export function validateParsedRow(row: ParsedStatementRow): string | null {
  if (!row.merchant || row.merchant.trim().length === 0) return 'Missing merchant name';
  if (!Number.isFinite(row.amount) || row.amount <= 0) return 'Amount must be greater than 0';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return 'Invalid date (YYYY-MM-DD required)';
  if (row.type !== 'income' && row.type !== 'expense') return 'Invalid transaction type';
  if (!TRANSACTION_CATEGORIES.includes(row.category)) return 'Invalid category';
  return null;
}
