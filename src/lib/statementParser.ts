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
  debit?: number;
  credit?: number;
  availableBalance?: number;
  uncertainFields?: string[];
  uncertainNote?: string;
}

export interface StatementDocumentAnalysis {
  isFinancialDocument: boolean;
  rejectionReason?: string;
  rows: ParsedStatementRow[];
  metadata?: StatementSummaryMetadata;
}

export interface StatementSummaryMetadata {
  openingBalance?: number;
  closingBalance?: number;
  availableBalance?: number;
  totalCredits?: number;
  totalDebits?: number;
  statementPeriod?: string;
  imageQuality?: 'clear' | 'fair' | 'poor_blurry';
  imageQualityNote?: string;
}

export type SupportedStatementFormat = 'csv' | 'pdf' | 'txt' | 'png' | 'jpeg';

export const STATEMENT_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const STATEMENT_MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB
export const STATEMENT_MAX_TEXT_BYTES = 10 * 1024 * 1024; // 10 MB

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function detectStatementFileFormat(
  fileName: string,
  mimeType?: string
): SupportedStatementFormat | null {
  const lower = (fileName || '').trim().toLowerCase();
  const mime = (mimeType || '').trim().toLowerCase();

  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.txt')) return 'txt';
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.png')) return 'png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'jpeg';

  if (mime === 'text/csv' || mime === 'application/csv') return 'csv';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpeg';

  return null;
}

export function validateStatementFileSize(
  sizeBytes: number,
  format: SupportedStatementFormat
): { valid: boolean; reason?: string } {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { valid: false, reason: 'The uploaded file is empty (0 bytes).' };
  }
  if (format === 'png' || format === 'jpeg') {
    if (sizeBytes < 64) {
      return {
        valid: false,
        reason: 'The uploaded image file is too small or corrupted to be a valid bank statement scan.',
      };
    }
    if (sizeBytes > STATEMENT_MAX_IMAGE_BYTES) {
      return {
        valid: false,
        reason: `Image exceeds the 10 MB upload limit (${formatFileSize(sizeBytes)}). Please compress or crop to statement pages.`,
      };
    }
  } else if (format === 'pdf' && sizeBytes > STATEMENT_MAX_PDF_BYTES) {
    return {
      valid: false,
      reason: 'PDF exceeds 25 MB limit. Split into monthly statements or export CSV.',
    };
  } else if ((format === 'csv' || format === 'txt') && sizeBytes > STATEMENT_MAX_TEXT_BYTES) {
    return {
      valid: false,
      reason: 'Text/CSV statement exceeds 10 MB limit.',
    };
  }
  return { valid: true };
}

export function validateImageFileSignature(
  bytes: Uint8Array,
  expectedFormat?: 'png' | 'jpeg'
): { valid: boolean; detectedFormat?: 'png' | 'jpeg'; reason?: string } {
  if (!bytes || bytes.length < 64) {
    return {
      valid: false,
      reason: 'Image file is truncated or corrupted (fewer than 64 bytes).',
    };
  }

  const isPng =
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;

  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

  if (!isPng && !isJpeg) {
    return {
      valid: false,
      reason:
        'Unsupported or spoofed image header. The file contents do not match a valid PNG or JPG/JPEG image.',
    };
  }

  if (isPng) {
    // Check IHDR chunk signature and positive dimensions
    const hasIhdr =
      bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
    if (!hasIhdr) {
      return {
        valid: false,
        reason: 'Corrupted PNG image: missing IHDR image header chunk.',
      };
    }
    const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    if (width === 0 || height === 0 || width > 20000 || height > 20000) {
      return {
        valid: false,
        reason: 'Corrupted PNG image: invalid image dimensions.',
      };
    }
  }

  const detectedFormat: 'png' | 'jpeg' = isPng ? 'png' : 'jpeg';
  if (expectedFormat && detectedFormat !== expectedFormat) {
    return {
      valid: false,
      detectedFormat,
      reason: `File extension/type expects ${expectedFormat.toUpperCase()}, but actual file signature is ${detectedFormat.toUpperCase()}.`,
    };
  }

  return { valid: true, detectedFormat };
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
    if (/freelance|consulting|invoice|payout|client|royalty|commission/i.test(lower)) {
      return { category: 'Income', confidence: 90, isRecurring: false };
    }
    return { category: 'Income', confidence: 84, isRecurring: false };
  }

  if (/neft|imps|rtgs|bank\s*transfer|self\s*transfer|upi\s*transfer|wallet\s*load/i.test(lower)) {
    return { category: 'Transfers', confidence: 88, isRecurring: false };
  }
  if (/swiggy|zomato|ubereats|doordash|starbucks|blue tokai|cafe|coffee|bakery|restaurant|dining|blinkit|zepto|instamart|bigbasket|grocer|mcdonald|kfc|domino/i.test(lower)) {
    return { category: 'Food & Dining', confidence: 95, isRecurring: false };
  }
  if (/rent|landlord|apartment|housing|mortgage|society\s*maint/i.test(lower)) {
    return { category: 'Housing', confidence: 95, isRecurring: true };
  }
  if (/electricity|bescom|water\s*bill|broadband|airtel|jiofiber|act\s*fibernet|gas\s*bill|mobile\s*recharge|postpaid/i.test(lower)) {
    return { category: 'Utilities', confidence: 95, isRecurring: true };
  }
  if (/emi|loan|insurance|premium|credit\s*card\s*bill/i.test(lower)) {
    return { category: 'Rent & Bills', confidence: 94, isRecurring: true };
  }
  if (/netflix|spotify|adobe|youtube\s*premium|icloud|amazon\s*prime|hotstar|apple\s*one|chatgpt|notion|figma|gym|membership/i.test(lower)) {
    return { category: 'Subscriptions', confidence: 97, isRecurring: true };
  }
  if (/hospital|clinic|pharmacy|apollo|1mg|pharmeasy|medplus|dental|doctor|diagnostic|lab/i.test(lower)) {
    return { category: 'Healthcare', confidence: 93, isRecurring: false };
  }
  if (/tuition|university|college|school|coursera|udemy|edx|book|exam\s*fee|academy/i.test(lower)) {
    return { category: 'Education', confidence: 92, isRecurring: false };
  }
  if (/pvr|inox|bookmyshow|cinema|movie|concert|steam|playstation|gaming|club/i.test(lower)) {
    return { category: 'Entertainment', confidence: 92, isRecurring: false };
  }
  if (/uber|ola|rapido|metro|petrol|diesel|shell|hpcl|bpcl|fastag|fuel|bus|parking|toll/i.test(lower)) {
    return { category: 'Transportation', confidence: 93, isRecurring: false };
  }
  if (/indigo|air\s*india|vistara|irctc|flight|hotel|makemytrip|airbnb|yatra|goibibo/i.test(lower)) {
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

export function extractStatementSummaryMetadata(rawText: string): StatementSummaryMetadata {
  const metadata: StatementSummaryMetadata = {};
  const openingMatch = rawText.match(/(?:opening\s*balance|b\/f|balance\s*brought\s*forward)[:\s₹$€£]*([\d,]+\.\d{1,2}|[\d,]+)/i);
  if (openingMatch?.[1]) {
    const val = cleanNumericAmount(openingMatch[1]);
    if (Number.isFinite(val)) metadata.openingBalance = val;
  }
  const closingMatch = rawText.match(/(?:closing\s*balance|c\/f|ending\s*balance|available\s*balance)[:\s₹$€£]*([\d,]+\.\d{1,2}|[\d,]+)/i);
  if (closingMatch?.[1]) {
    const val = cleanNumericAmount(closingMatch[1]);
    if (Number.isFinite(val)) metadata.closingBalance = val;
  }
  const creditsMatch = rawText.match(/(?:total\s*credits?|total\s*deposits?)[:\s₹$€£]*([\d,]+\.\d{1,2}|[\d,]+)/i);
  if (creditsMatch?.[1]) {
    const val = cleanNumericAmount(creditsMatch[1]);
    if (Number.isFinite(val)) metadata.totalCredits = val;
  }
  const debitsMatch = rawText.match(/(?:total\s*debits?|total\s*withdrawals?)[:\s₹$€£]*([\d,]+\.\d{1,2}|[\d,]+)/i);
  if (debitsMatch?.[1]) {
    const val = cleanNumericAmount(debitsMatch[1]);
    if (Number.isFinite(val)) metadata.totalDebits = val;
  }
  const periodMatch = rawText.match(/(?:statement\s*period|from)[:\s]+(\d{1,2}[/-][A-Za-z0-9]{2,9}[/-]\d{2,4})\s+(?:to|-)\s+(\d{1,2}[/-][A-Za-z0-9]{2,9}[/-]\d{2,4})/i);
  if (periodMatch?.[1] && periodMatch?.[2]) {
    const d1 = normalizeDateString(periodMatch[1]);
    const d2 = normalizeDateString(periodMatch[2]);
    if (d1 && d2) metadata.statementPeriod = `${d1} to ${d2}`;
  }
  return metadata;
}

/**
 * Deterministic tabular/line parser for text extracted from PDF bank statements or plain-text ledgers.
 */
export function analyzeBankTextDocument(
  rawText: string,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): StatementDocumentAnalysis {
  const clean = rawText.trim();
  const metadata = extractStatementSummaryMetadata(clean);
  if (!clean || clean.length < 20) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'Extracted text was empty or too short to contain bank statement rows.',
      rows: [],
      metadata,
    };
  }

  const lines = clean.split(/\r?\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 12);
  const rows: ParsedStatementRow[] = [];

  // Match lines starting with a date and containing at least one monetary amount
  const leadingDateRegex = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-\s/][A-Za-z]{3,9}[-\s/,]*\d{2,4}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4})\s+(.+)$/;

  for (const line of lines) {
    if (/(opening\s*balance|closing\s*balance|brought\s*forward|carried\s*forward|page\s+\d+\s+of\s+\d+)/i.test(line)) {
      continue;
    }
    const m = line.match(leadingDateRegex);
    if (!m) continue;

    const isoDate = normalizeDateString(m[1]);
    if (!isoDate) continue;

    let body = m[2].trim();
    // Extract trailing amounts (commonly [Transaction Amount] [Running Balance] or [Debit] [Credit] [Balance])
    const amtMatches = [...body.matchAll(/([+-]?(?:[₹$€£]|INR|Rs\.?)?\s*[\d,]+\.\d{2}(?:\s*(?:CR|DR))?)/gi)];
    if (amtMatches.length === 0) continue;

    // Pick transaction amount: if 2+ decimal amounts at end (amount + running balance), first of last pair is txn amount
    const candidateMatch = amtMatches.length >= 2 ? amtMatches[amtMatches.length - 2] : amtMatches[amtMatches.length - 1];
    const amtStr = candidateMatch[1];
    const amount = Math.abs(cleanNumericAmount(amtStr));
    if (amount <= 0 || !Number.isFinite(amount)) continue;

    const isCredit =
      /\bcr\b|\+\s*[\d,]|credit|credited|salary|deposit|refund|dividend|interest/i.test(amtStr + ' ' + body) &&
      !/\bdr\b|debit|debited|withdrawn/i.test(amtStr);
    const txType: 'income' | 'expense' = isCredit ? 'income' : 'expense';

    // Strip numeric amount columns from the end to isolate merchant description
    const firstAmtIdx = amtMatches[0].index ?? body.length;
    let merchantRaw = body.slice(0, firstAmtIdx).replace(/\b(?:CR|DR)\b/gi, '').trim();
    if (!merchantRaw || merchantRaw.length < 2) {
      merchantRaw = body.replace(amtStr, '').trim().slice(0, 80);
    }

    const refMatch = line.match(/(?:ref(?:\s*no\.?|\s*#|:)?|utr(?:\s*no\.?|:)?|upi\/)([A-Za-z0-9_-]{5,32})/i);
    const reference = refMatch?.[1]?.trim();

    const merchant = (merchantRaw || 'Bank Statement Entry').slice(0, 120);
    const classified = classifyMerchantDeterministic(merchant, txType, learnedRules);

    rows.push({
      merchant,
      date: isoDate,
      amount: Number(amount.toFixed(2)),
      type: txType,
      category: classified.category,
      confidence: Math.max(82, classified.confidence - 4),
      isRecurring: classified.isRecurring,
      notes: 'Extracted from PDF text statement',
      ...(reference ? { reference } : {}),
    });
  }

  if (rows.length === 0) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'Could not deterministically match ledger rows in the extracted text.',
      rows: [],
      metadata,
    };
  }

  return {
    isFinancialDocument: true,
    rows,
    metadata,
  };
}

export interface RawOcrStatementRow {
  merchant?: unknown;
  date?: unknown;
  debit?: unknown;
  credit?: unknown;
  amount?: unknown;
  type?: unknown;
  category?: unknown;
  confidence?: unknown;
  isRecurring?: unknown;
  reference?: unknown;
  availableBalance?: unknown;
  uncertainFields?: unknown;
  uncertainNote?: unknown;
  notes?: unknown;
}

export interface RawOcrStatementPayload {
  isFinancialDocument?: unknown;
  isImageOnlyOrUnreadable?: unknown;
  rejectionReason?: unknown;
  transactions?: RawOcrStatementRow[];
  metadata?: {
    openingBalance?: unknown;
    closingBalance?: unknown;
    availableBalance?: unknown;
    totalCredits?: unknown;
    totalDebits?: unknown;
    statementPeriod?: unknown;
    imageQuality?: unknown;
    imageQualityNote?: unknown;
  };
}

export function normalizeOcrStatementResponse(
  payload: RawOcrStatementPayload,
  learnedRules: Array<Pick<CategoryRule, 'merchantPattern' | 'category'>>
): StatementDocumentAnalysis {
  const rawMeta = payload.metadata;
  const parseOptNum = (v: unknown): number | undefined => {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Number(v.toFixed(2));
    if (typeof v === 'string' && v.trim().length > 0) {
      const cleaned = cleanNumericAmount(v);
      if (Number.isFinite(cleaned) && cleaned >= 0) return Number(cleaned.toFixed(2));
    }
    return undefined;
  };

  const imageQualityRaw = typeof rawMeta?.imageQuality === 'string' ? rawMeta.imageQuality : undefined;
  const imageQuality: StatementSummaryMetadata['imageQuality'] =
    imageQualityRaw === 'clear' || imageQualityRaw === 'fair' || imageQualityRaw === 'poor_blurry'
      ? imageQualityRaw
      : undefined;

  const metadata: StatementSummaryMetadata | undefined = rawMeta
    ? {
        ...(parseOptNum(rawMeta.openingBalance) !== undefined
          ? { openingBalance: parseOptNum(rawMeta.openingBalance) }
          : {}),
        ...(parseOptNum(rawMeta.closingBalance) !== undefined
          ? { closingBalance: parseOptNum(rawMeta.closingBalance) }
          : {}),
        ...(parseOptNum(rawMeta.availableBalance) !== undefined
          ? { availableBalance: parseOptNum(rawMeta.availableBalance) }
          : {}),
        ...(parseOptNum(rawMeta.totalCredits) !== undefined
          ? { totalCredits: parseOptNum(rawMeta.totalCredits) }
          : {}),
        ...(parseOptNum(rawMeta.totalDebits) !== undefined
          ? { totalDebits: parseOptNum(rawMeta.totalDebits) }
          : {}),
        ...(typeof rawMeta.statementPeriod === 'string' && rawMeta.statementPeriod.trim()
          ? { statementPeriod: rawMeta.statementPeriod.trim().slice(0, 80) }
          : {}),
        ...(imageQuality ? { imageQuality } : {}),
        ...(typeof rawMeta.imageQualityNote === 'string' && rawMeta.imageQualityNote.trim()
          ? { imageQualityNote: rawMeta.imageQualityNote.trim().slice(0, 200) }
          : {}),
      }
    : undefined;

  const rawRows = Array.isArray(payload.transactions) ? payload.transactions : [];
  if (payload.isFinancialDocument === false || rawRows.length === 0) {
    return {
      isFinancialDocument: false,
      rejectionReason:
        typeof payload.rejectionReason === 'string' && payload.rejectionReason.trim()
          ? payload.rejectionReason.trim()
          : payload.isImageOnlyOrUnreadable
            ? 'Image is too blurry, dark, rotated, or low-quality to read transaction rows reliably.'
            : 'No valid debit or credit transactions detected in the uploaded image.',
      rows: [],
      metadata,
    };
  }

  const normalized: ParsedStatementRow[] = [];

  for (const r of rawRows) {
    if (!r || typeof r !== 'object') continue;

    const rawDateStr = typeof r.date === 'string' ? r.date.trim() : '';
    const isoDate = rawDateStr ? normalizeDateString(rawDateStr) ?? '' : '';

    const rawMerchant = typeof r.merchant === 'string' ? r.merchant.replace(/\s+/g, ' ').trim() : '';
    const merchant = rawMerchant.slice(0, 120);

    const debitNum = parseOptNum(r.debit) ?? 0;
    const creditNum = parseOptNum(r.credit) ?? 0;
    const rawAmountNum = parseOptNum(r.amount) ?? 0;

    let txType: 'income' | 'expense' = r.type === 'income' ? 'income' : 'expense';
    let amount = rawAmountNum;

    if (creditNum > 0 && debitNum === 0) {
      amount = creditNum;
      txType = 'income';
    } else if (debitNum > 0 && creditNum === 0) {
      amount = debitNum;
      txType = 'expense';
    }

    // Skip rows that are completely empty with no description and no amount
    if (!merchant && amount <= 0) continue;

    const ruleMatch = classifyMerchantDeterministic(merchant || 'Bank Entry', txType, learnedRules);
    const rawCat = typeof r.category === 'string' ? r.category : '';
    const category: TransactionCategory =
      ruleMatch.confidence >= 99
        ? ruleMatch.category
        : TRANSACTION_CATEGORIES.includes(rawCat as TransactionCategory)
          ? (rawCat as TransactionCategory)
          : ruleMatch.category;

    const rawConf = typeof r.confidence === 'number' && Number.isFinite(r.confidence) ? Math.round(r.confidence) : 80;
    const confidence = Math.min(100, Math.max(20, rawConf));

    const uncertainSet = new Set<string>(
      Array.isArray(r.uncertainFields)
        ? r.uncertainFields.map((f) => String(f).trim()).filter(Boolean)
        : []
    );

    if (!isoDate) uncertainSet.add('date');
    if (!merchant) uncertainSet.add('merchant');
    if (amount <= 0) uncertainSet.add('amount');
    if (confidence < 80 && uncertainSet.size === 0) {
      uncertainSet.add('review_low_confidence');
    }

    const reference =
      typeof r.reference === 'string' && r.reference.trim() ? r.reference.trim().slice(0, 80) : undefined;
    const availableBalance = parseOptNum(r.availableBalance);
    const uncertainNote =
      typeof r.uncertainNote === 'string' && r.uncertainNote.trim()
        ? r.uncertainNote.trim().slice(0, 200)
        : uncertainSet.size > 0
          ? `Verify ${Array.from(uncertainSet).join(', ')} from statement image before reconciling.`
          : undefined;

    normalized.push({
      merchant,
      date: isoDate,
      amount: Number(amount.toFixed(2)),
      type: txType,
      category,
      confidence,
      isRecurring: Boolean(r.isRecurring) || ruleMatch.isRecurring,
      notes:
        typeof r.notes === 'string' && r.notes.trim()
          ? r.notes.trim().slice(0, 300)
          : 'Extracted via OCR from statement image',
      ...(reference ? { reference } : {}),
      ...(debitNum > 0 ? { debit: debitNum } : txType === 'expense' && amount > 0 ? { debit: amount } : {}),
      ...(creditNum > 0 ? { credit: creditNum } : txType === 'income' && amount > 0 ? { credit: amount } : {}),
      ...(availableBalance !== undefined ? { availableBalance } : {}),
      ...(uncertainSet.size > 0 ? { uncertainFields: Array.from(uncertainSet) } : {}),
      ...(uncertainNote ? { uncertainNote } : {}),
    });
  }

  if (normalized.length === 0) {
    return {
      isFinancialDocument: false,
      rejectionReason: 'No valid debit or credit transaction rows could be extracted from the image.',
      rows: [],
      metadata,
    };
  }

  return {
    isFinancialDocument: true,
    rows: normalized,
    metadata,
  };
}
