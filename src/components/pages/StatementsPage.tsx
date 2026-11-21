import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  FileText,
  FileWarning,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { ApiError, apiPost } from '../../lib/apiClient';
import { addImportLog, addTransactionsBatchChunked } from '../../lib/firestoreService';
import { formatCurrency, formatDisplayDate } from '../../lib/formatters';
import {
  analyzeCsvDocument,
  analyzeSmsDocument,
  buildDuplicateSignature,
  ParsedStatementRow,
  validateParsedRow,
} from '../../lib/statementParser';
import { TransactionCategory, TRANSACTION_CATEGORIES } from '../../types/finance';
import { Button, Card } from '../ui/Primitives';

interface ExtractedRow extends ParsedStatementRow {
  tempId: string;
  isDuplicate: boolean;
  validationError: string | null;
  selected: boolean;
}

interface ParseStatementApiResponse {
  isFinancialDocument?: boolean;
  isImageOnlyOrUnreadable?: boolean;
  rejectionReason?: string;
  transactions: ParsedStatementRow[];
}

export function StatementsPage() {
  const { user, profile, transactions, categoryRules, importLogs } = useFinance();
  const currency = profile?.currency ?? 'INR';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mode, setMode] = useState<'file' | 'sms'>('file');
  const [dragOver, setDragOver] = useState(false);
  const [smsText, setSmsText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [progressLabel, setProgressLabel] = useState('');
  const [parseMethod, setParseMethod] = useState<'deterministic' | 'ai' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rejectionDetails, setRejectionDetails] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<ExtractedRow[]>([]);
  const [importSource, setImportSource] = useState<'csv' | 'pdf' | 'sms'>('csv');
  const [activeFileName, setActiveFileName] = useState<string>('Statement Import');

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    completed: number;
    total: number;
    batchIndex: number;
    totalBatches: number;
  } | null>(null);
  const [failedRows, setFailedRows] = useState<ExtractedRow[]>([]);

  const existingSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const tx of transactions) {
      set.add(buildDuplicateSignature(tx.date, tx.amount, tx.merchant));
    }
    return set;
  }, [transactions]);

  const applyLearnedRule = (merchant: string, suggested: TransactionCategory): TransactionCategory => {
    const lower = merchant.toLowerCase();
    const matched = categoryRules.find((r) => lower.includes(r.merchantPattern.toLowerCase()));
    return matched ? matched.category : suggested;
  };

  const enrichExtracted = (rows: ParsedStatementRow[], method: 'deterministic' | 'ai') => {
    const seenInBatch = new Set<string>();
    const mapped: ExtractedRow[] = rows.map((r, idx) => {
      const cat = applyLearnedRule(r.merchant, r.category);
      const rowWithCat: ParsedStatementRow = { ...r, category: cat };
      const sig = buildDuplicateSignature(r.date, r.amount, r.merchant);
      const isDuplicate = existingSignatures.has(sig) || seenInBatch.has(sig);
      seenInBatch.add(sig);
      const validationError = validateParsedRow(rowWithCat);
      return {
        ...rowWithCat,
        tempId: `ext_${Date.now()}_${idx}`,
        isDuplicate,
        validationError,
        selected: !isDuplicate && !validationError,
      };
    });
    setParseMethod(method);
    setFailedRows([]);
    setExtracted(mapped);
  };

  const logRejectedDocument = async (
    fileName: string,
    source: 'csv' | 'pdf' | 'sms',
    reason: string
  ) => {
    if (!user) return;
    await addImportLog(user.uid, {
      fileName,
      source,
      totalExtracted: 0,
      importedCount: 0,
      duplicateCount: 0,
      skippedCount: 0,
      status: 'rejected_non_financial',
      summaryNote: `No transactions detected in this document. ${reason}`,
    }).catch(() => {});
  };

  const parseWithAiInChunks = async (
    textContent: string,
    sourceType: 'csv' | 'sms'
  ): Promise<ParseStatementApiResponse> => {
    const rulesPayload = categoryRules.map((r) => ({
      merchantPattern: r.merchantPattern,
      category: r.category,
    }));
    const MAX_CHUNK = 32000;
    if (textContent.length <= MAX_CHUNK) {
      return apiPost<ParseStatementApiResponse>('/api/ai/parse-statement', {
        textContent,
        sourceType,
        learnedRules: rulesPayload,
      });
    }

    const lines = textContent.split(/\r?\n/);
    const header = lines[0] ?? '';
    const chunks: string[] = [];
    let current = header;
    for (let i = 1; i < lines.length; i++) {
      if (current.length + lines[i].length + 1 > MAX_CHUNK) {
        chunks.push(current);
        current = sourceType === 'csv' ? `${header}\n${lines[i]}` : lines[i];
      } else {
        current += `\n${lines[i]}`;
      }
    }
    if (current.trim()) chunks.push(current);

    const collected: ParsedStatementRow[] = [];
    let lastRejection: string | undefined;
    for (let idx = 0; idx < chunks.length; idx++) {
      setProgressLabel(`Inspecting document segment ${idx + 1} of ${chunks.length}...`);
      const data = await apiPost<ParseStatementApiResponse>('/api/ai/parse-statement', {
        textContent: chunks[idx],
        sourceType,
        learnedRules: rulesPayload,
      });
      if (data.isFinancialDocument === false && data.rejectionReason) {
        lastRejection = data.rejectionReason;
      }
      collected.push(...(data.transactions ?? []));
    }
    return {
      isFinancialDocument: collected.length > 0,
      rejectionReason: lastRejection,
      transactions: collected,
    };
  };

  const handleFileProcess = async (file: File) => {
    setError(null);
    setRejectionDetails(null);
    setSuccessMsg(null);
    setFailedRows([]);
    setExtracted([]);
    setActiveFileName(file.name);
    setParsing(true);
    setProgressLabel(`Inspecting ${file.name}...`);

    try {
      if (file.size === 0) {
        const reason = 'The uploaded file is empty (0 bytes).';
        setError('No transactions detected in this document.');
        setRejectionDetails(reason);
        setProgressLabel('');
        await logRejectedDocument(file.name, 'csv', reason);
        return;
      }

      const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
      const isTxt = file.name.toLowerCase().endsWith('.txt') || file.type === 'text/plain';

      if (isCsv || isTxt) {
        setImportSource('csv');
        const textContent = await file.text();
        if (!textContent.trim()) {
          const reason = 'The uploaded file contains no readable text.';
          setError('No transactions detected in this document.');
          setRejectionDetails(reason);
          setProgressLabel('');
          await logRejectedDocument(file.name, 'csv', reason);
          return;
        }

        const learned = categoryRules.map((r) => ({
          merchantPattern: r.merchantPattern,
          category: r.category,
        }));

        if (isCsv) {
          setProgressLabel('Validating CSV columns and deterministic ledger rows...');
          const csvCheck = analyzeCsvDocument(textContent, learned);
          if (csvCheck.rows.length > 0) {
            enrichExtracted(csvCheck.rows, 'deterministic');
            setProgressLabel(`Parsed ${csvCheck.rows.length} transactions deterministically.`);
            return;
          }
          const reason =
            csvCheck.rejectionReason ||
            'No transaction table or valid debit/credit columns found in this CSV.';
          setError('No transactions detected in this document.');
          setRejectionDetails(reason);
          setProgressLabel('');
          await logRejectedDocument(file.name, 'csv', reason);
          return;
        }

        // Plain TXT file: try CSV delimiter first, then deterministic banking SMS alerts, then AI verification
        const csvCheck = analyzeCsvDocument(textContent, learned);
        if (csvCheck.rows.length > 0) {
          enrichExtracted(csvCheck.rows, 'deterministic');
          setProgressLabel(`Parsed ${csvCheck.rows.length} structured ledger rows.`);
          return;
        }

        const smsCheck = analyzeSmsDocument(textContent, learned);
        if (smsCheck.rows.length > 0) {
          enrichExtracted(smsCheck.rows, 'deterministic');
          setProgressLabel(`Parsed ${smsCheck.rows.length} text transaction entries.`);
          return;
        }

        setProgressLabel('Verifying document structure with Gemini financial validator...');
        const aiRes = await parseWithAiInChunks(textContent, 'csv');
        if (aiRes.isFinancialDocument === false || !aiRes.transactions || aiRes.transactions.length === 0) {
          const reason =
            aiRes.rejectionReason ||
            'Uploaded text does not contain valid financial debit or credit transaction records.';
          setError('No transactions detected in this document.');
          setRejectionDetails(reason);
          setProgressLabel('');
          await logRejectedDocument(file.name, 'csv', reason);
          return;
        }
        enrichExtracted(aiRes.transactions, 'ai');
        setProgressLabel(`Extracted ${aiRes.transactions.length} transactions from document.`);
      } else {
        setImportSource('pdf');
        if (file.size > 10 * 1024 * 1024) {
          setError('File exceeds 10 MB limit. Please upload a smaller PDF statement or export as CSV.');
          setProgressLabel('');
          return;
        }
        const mimeType = file.type || 'application/pdf';
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) {
          binary += String.fromCharCode(bytes[i]);
        }
        const fileBase64 = btoa(binary);
        setProgressLabel('Validating & extracting transactions from PDF / image statement...');
        const data = await apiPost<ParseStatementApiResponse>('/api/ai/parse-statement', {
          fileBase64,
          mimeType,
          sourceType: 'pdf',
          learnedRules: categoryRules.map((r) => ({
            merchantPattern: r.merchantPattern,
            category: r.category,
          })),
        });

        if (
          data.isFinancialDocument === false ||
          data.isImageOnlyOrUnreadable ||
          !data.transactions ||
          data.transactions.length === 0
        ) {
          const reason =
            data.rejectionReason ||
            (data.isImageOnlyOrUnreadable
              ? 'This PDF appears scanned/image-only or unreadable without extractable transaction rows.'
              : 'Uploaded document appears unrelated to financial statements or contains no transaction table.');
          setError('No transactions detected in this document.');
          setRejectionDetails(reason);
          setProgressLabel('');
          await logRejectedDocument(file.name, 'pdf', reason);
          return;
        }
        enrichExtracted(data.transactions, 'ai');
        setProgressLabel(`Extracted ${data.transactions.length} transactions from document.`);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to parse uploaded document.';
      setError(msg);
      setProgressLabel('');
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSmsParse = async () => {
    if (!smsText.trim()) {
      setError('Paste one or more bank transaction SMS alerts first.');
      return;
    }
    setError(null);
    setRejectionDetails(null);
    setSuccessMsg(null);
    setFailedRows([]);
    setExtracted([]);
    setActiveFileName('SMS Alert Batch');
    setParsing(true);
    setImportSource('sms');
    setProgressLabel('Inspecting text for bank debit/credit patterns...');

    try {
      const learned = categoryRules.map((r) => ({
        merchantPattern: r.merchantPattern,
        category: r.category,
      }));
      const smsCheck = analyzeSmsDocument(smsText, learned);
      if (smsCheck.rows.length > 0) {
        enrichExtracted(smsCheck.rows, 'deterministic');
        setProgressLabel(`Extracted ${smsCheck.rows.length} SMS transaction(s) deterministically.`);
        return;
      }

      setProgressLabel('Validating text structure via Gemini parser...');
      const aiRes = await parseWithAiInChunks(smsText, 'sms');
      if (aiRes.isFinancialDocument === false || !aiRes.transactions || aiRes.transactions.length === 0) {
        const reason =
          aiRes.rejectionReason ||
          'No valid debit or credit records detected in the pasted text.';
        setError('No transactions detected in this document.');
        setRejectionDetails(reason);
        setProgressLabel('');
        await logRejectedDocument('SMS Alert Paste', 'sms', reason);
        return;
      }
      enrichExtracted(aiRes.transactions, 'ai');
      setProgressLabel(`Extracted ${aiRes.transactions.length} SMS alert(s).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not parse SMS text.');
      setProgressLabel('');
    } finally {
      setParsing(false);
    }
  };

  const persistSelectedRows = async (rowsToSave: ExtractedRow[]) => {
    if (!user) return;
    const validRows = rowsToSave.filter((r) => !r.validationError);
    if (validRows.length === 0) {
      setError('No valid rows selected for import. Fix or uncheck invalid rows.');
      return;
    }

    setImporting(true);
    setError(null);
    setRejectionDetails(null);
    setSuccessMsg(null);
    setImportProgress({
      completed: 0,
      total: validRows.length,
      batchIndex: 0,
      totalBatches: Math.ceil(validRows.length / 50),
    });

    const dupesInPreview = extracted.filter((r) => r.isDuplicate).length;
    const skippedUnchecked = extracted.length - validRows.length;

    try {
      const payload = validRows.map((r) => ({
        merchant: r.merchant,
        date: r.date,
        amount: r.amount,
        type: r.type,
        category: r.category,
        confidence: r.confidence,
        source: importSource,
        notes: r.notes,
        reference: r.reference,
        isRecurring: r.isRecurring,
        _tempId: r.tempId,
      }));

      const result = await addTransactionsBatchChunked(
        user.uid,
        payload,
        (completed, total, batchIndex, totalBatches) => {
          setImportProgress({ completed, total, batchIndex, totalBatches });
        },
        50
      );

      await addImportLog(user.uid, {
        fileName: activeFileName,
        source: importSource,
        totalExtracted: extracted.length,
        importedCount: result.succeededCount,
        duplicateCount: dupesInPreview,
        skippedCount: skippedUnchecked + result.failedItems.length,
        status: result.failedItems.length > 0 ? 'partial' : 'success',
        summaryNote: `Imported ${result.succeededCount} of ${extracted.length} extracted entries (${dupesInPreview} duplicates skipped).`,
      }).catch(() => {});

      if (result.failedItems.length > 0) {
        const failedIds = new Set(result.failedItems.map((f) => f._tempId));
        const remaining = extracted.filter((r) => failedIds.has(r.tempId));
        setFailedRows(remaining);
        setExtracted(remaining);
        setError(
          `Partially imported: ${result.succeededCount} saved, ${remaining.length} failed (${result.errors[0] ?? 'transient error'}). Click Retry Failed Records below.`
        );
        if (result.succeededCount > 0) {
          setSuccessMsg(`${result.succeededCount} transactions saved and synced to your Dashboard.`);
        }
      } else {
        setFailedRows([]);
        setExtracted([]);
        setSmsText('');
        setProgressLabel('');
        setSuccessMsg(
          `Successfully imported ${result.succeededCount} transaction(s) into your Living Money Model. Dashboard, Health Score, and Data Confidence metrics refreshed.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save imported transactions.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleConfirmImport = async () => {
    const toImport = extracted.filter((r) => r.selected);
    if (toImport.length === 0) {
      setError('Select at least one valid transaction to import.');
      return;
    }
    await persistSelectedRows(toImport);
  };

  const handleRetryFailed = async () => {
    if (failedRows.length === 0) return;
    await persistSelectedRows(failedRows);
  };

  const duplicateCount = extracted.filter((r) => r.isDuplicate).length;
  const invalidCount = extracted.filter((r) => Boolean(r.validationError)).length;
  const selectedCount = extracted.filter((r) => r.selected && !r.validationError).length;

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-[#3B281B]">Import Your Transactions</h2>
            <p className="text-xs sm:text-sm text-[#6B5342]">
              Fast deterministic CSV/SMS ingestion with strict validation against non-financial documents.
            </p>
          </div>
          <div className="inline-flex p-1 bg-[#E5DBC9] rounded-xl self-start">
            <button
              type="button"
              onClick={() => setMode('file')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'file' ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
              }`}
            >
              PDF / CSV Upload
            </button>
            <button
              type="button"
              onClick={() => setMode('sms')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'sms' ? 'bg-[#5A3E2B] text-[#FAF6EC]' : 'text-[#5A3E2B]'
              }`}
            >
              Transaction SMS Import
            </button>
          </div>
        </div>

        {mode === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileProcess(file);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 text-center transition-colors cursor-pointer ${
              dragOver
                ? 'border-[#87A96B] bg-[#E8EFE1]'
                : 'border-[#CBBDA6] bg-[#F4EFE4] hover:border-[#87A96B]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.pdf,.txt,.png,.jpg,.jpeg"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileProcess(file);
              }}
            />
            <div className="w-12 h-12 rounded-2xl bg-[#E8EFE1] text-[#6E8F53] flex items-center justify-center mx-auto mb-3">
              {parsing ? <Loader2 className="w-6 h-6 animate-spin" /> : <UploadCloud className="w-6 h-6" />}
            </div>
            <p className="text-base font-semibold text-[#3B281B]">
              Drag & drop your bank statement here or click to browse
            </p>
            <p className="text-xs text-[#6B5342] mt-1">
              Supports CSV exports, PDF statements, TXT ledgers, or screenshots (non-financial files are safely rejected)
            </p>

            <div className="mt-4 flex items-center justify-center gap-4 text-xs font-semibold text-[#5A3E2B]">
              <span className="inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[#D5851F]" /> PDF
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E8F53]" /> CSV (Instant)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MessageSquareText className="w-3.5 h-3.5 text-[#5A3E2B]" /> SMS
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              rows={5}
              placeholder="Paste bank debit/credit SMS alerts here, e.g.:&#10;Rs.480.00 debited from A/c XX4821 on 20-Nov-26 at SWIGGY BANGALORE.&#10;INR 2,199 spent on Card XX1094 at AMAZON RETAIL on 19-Nov-26."
              className="w-full rounded-xl bg-[#FAF6EC] border border-[#CFC3AE] p-3.5 text-sm text-[#3B281B] focus:outline-none focus:border-[#5A3E2B]"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  setSmsText(
                    'INR 480.00 debited from A/c XX4821 on 2026-11-20 at Swiggy Bangalore Ref UPI94827.\nINR 2,199.00 spent on Card XX1094 at Amazon Retail on 2026-11-19.\nCredited INR 70,000.00 Salary Credit from TechCorp on 2026-11-01.'
                  )
                }
                className="text-xs font-semibold text-[#6E8F53] hover:underline cursor-pointer"
              >
                Insert sample SMS alerts
              </button>
              <Button variant="walnut" onClick={handleSmsParse} disabled={parsing}>
                {parsing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Parsing SMS...
                  </>
                ) : (
                  'Extract Transactions from SMS'
                )}
              </Button>
            </div>
          </div>
        )}

        {(parsing || progressLabel) && (
          <div className="mt-4 p-3 rounded-xl bg-[#EAE0CE] flex items-center justify-between gap-2.5 text-xs font-medium text-[#4A3424]">
            <div className="flex items-center gap-2.5">
              {parsing ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#6E8F53] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#6E8F53] shrink-0" />
              )}
              <span>{progressLabel}</span>
            </div>
            {parseMethod && !parsing && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FAF6EC] text-[11px] font-semibold text-[#5A3E2B] border border-[#D8CCB7] shrink-0">
                {parseMethod === 'deterministic' ? (
                  <>
                    <Cpu className="w-3 h-3 text-[#6E8F53]" /> Deterministic Engine
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3 h-3 text-[#D5851F]" /> AI Document Validator
                  </>
                )}
              </span>
            )}
          </div>
        )}

        {importProgress && (
          <div className="mt-4 p-3.5 rounded-xl bg-[#FAF6EC] border border-[#D8CCB7] space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#3B281B]">
              <span>
                Saving batch {importProgress.batchIndex} of {importProgress.totalBatches}...
              </span>
              <span className="tabular-nums">
                {importProgress.completed} / {importProgress.total} records
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#E5DBC9] overflow-hidden">
              <div
                className="h-full bg-[#87A96B] transition-all duration-300"
                style={{
                  width: `${Math.round((importProgress.completed / Math.max(1, importProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 p-3.5 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs text-[#7D2B1D] space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span className="inline-flex items-center gap-1.5">
                <FileWarning className="w-4 h-4 shrink-0" />
                {error}
              </span>
              {failedRows.length > 0 && (
                <Button variant="danger" size="sm" onClick={handleRetryFailed} disabled={importing}>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Failed ({failedRows.length})
                </Button>
              )}
            </div>
            {rejectionDetails && <p className="text-[11.5px] text-[#7D2B1D]/90 pl-5">{rejectionDetails}</p>}
          </div>
        )}

        {successMsg && (
          <div className="mt-4 p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B]">
            {successMsg}
          </div>
        )}
      </Card>

      {/* Extracted Preview & Duplicate / Validation Detection */}
      {extracted.length > 0 && (
        <Card>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-base font-bold text-[#3B281B]">
                Extracted Transaction Preview ({extracted.length})
              </h3>
              <p className="text-xs text-[#6B5342]">
                {duplicateCount > 0
                  ? `${duplicateCount} duplicate(s) unchecked automatically. `
                  : 'No duplicates detected against your ledger. '}
                {invalidCount > 0 && `${invalidCount} invalid row(s) flagged.`}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setExtracted((prev) =>
                    prev.map((item) => ({
                      ...item,
                      selected: !item.isDuplicate && !item.validationError,
                    }))
                  )
                }
              >
                Select Valid New
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setExtracted([]);
                  setFailedRows([]);
                }}
              >
                Discard
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmImport}
                disabled={importing || selectedCount === 0}
              >
                {importing ? 'Importing Batches...' : `Confirm & Import (${selectedCount})`}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="sticky top-0 bg-[#EDE5D6] z-10">
                <tr className="border-b border-[#DFD5C3] text-xs text-[#6B5342]">
                  <th className="py-2.5 pr-3">Import</th>
                  <th className="py-2.5 pr-3">Date</th>
                  <th className="py-2.5 pr-3">Merchant</th>
                  <th className="py-2.5 pr-3">Ref</th>
                  <th className="py-2.5 pr-3">Category</th>
                  <th className="py-2.5 pr-3">Type</th>
                  <th className="py-2.5 pr-3 text-right">Amount</th>
                  <th className="py-2.5 text-right">Confidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DEC9]">
                {extracted.map((row) => (
                  <tr
                    key={row.tempId}
                    className={
                      row.validationError
                        ? 'bg-[#F9E4DF]/60'
                        : row.isDuplicate
                          ? 'bg-[#F7EAD7]/60'
                          : ''
                    }
                  >
                    <td className="py-2.5 pr-3">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        disabled={Boolean(row.validationError)}
                        onChange={(e) =>
                          setExtracted((prev) =>
                            prev.map((item) =>
                              item.tempId === row.tempId ? { ...item, selected: e.target.checked } : item
                            )
                          )
                        }
                        className="w-4 h-4 accent-[#5A3E2B] cursor-pointer"
                      />
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-xs text-[#6B5342] tabular-nums">
                      {formatDisplayDate(row.date)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-[#3B281B]">{row.merchant}</div>
                      {row.isDuplicate && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#B4532A]">
                          <AlertTriangle className="w-3 h-3" /> Potential duplicate
                        </span>
                      )}
                      {row.validationError && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#962D1F]">
                          <AlertTriangle className="w-3 h-3" /> {row.validationError}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-[11px] font-mono text-[#7D6857]">
                      {row.reference || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <select
                        value={row.category}
                        onChange={(e) =>
                          setExtracted((prev) =>
                            prev.map((item) =>
                              item.tempId === row.tempId
                                ? { ...item, category: e.target.value as TransactionCategory }
                                : item
                            )
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#FAF6EC] border border-[#CFC3AE] text-xs font-medium text-[#3B281B]"
                      >
                        {TRANSACTION_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 pr-3 text-xs capitalize text-[#6B5342]">{row.type}</td>
                    <td
                      className={`py-2.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                        row.type === 'income' ? 'text-[#5A7B41]' : 'text-[#3B281B]'
                      }`}
                    >
                      {row.type === 'income' ? '+' : '-'}
                      {formatCurrency(row.amount, currency)}
                    </td>
                    <td className="py-2.5 text-right text-xs font-mono text-[#6B5342] tabular-nums">
                      {row.confidence}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Recent Import Audit History */}
      {importLogs.length > 0 && (
        <Card>
          <h3 className="text-base font-bold text-[#3B281B] mb-3">Recent Import History</h3>
          <div className="divide-y divide-[#E5DCCB]">
            {importLogs.slice(0, 6).map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-[#3B281B]">{log.fileName}</span>
                  <span className="ml-2 uppercase text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#EAE0CE] text-[#5A3E2B]">
                    {log.source}
                  </span>
                  <p className="text-[#6B5342] mt-0.5">{log.summaryNote}</p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                    log.status === 'success'
                      ? 'bg-[#E4EEDB] text-[#3F592B]'
                      : log.status === 'partial'
                        ? 'bg-[#F7EAD7] text-[#8C5214]'
                        : 'bg-[#F9E4DF] text-[#7D2B1D]'
                  }`}
                >
                  {log.status === 'rejected_non_financial' ? 'Rejected' : log.status}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
