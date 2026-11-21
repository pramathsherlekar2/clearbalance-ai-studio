import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  FileCheck2,
  FileImage,
  FileWarning,
  Loader2,
  PlusCircle,
  RefreshCw,
  Scale,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { extractText, getDocumentProxy } from 'unpdf';
import { useFinance } from '../../context/FinanceContext';
import { ApiError, apiPost } from '../../lib/apiClient';
import {
  addReconciliationLog,
  addTransaction,
  deleteTransaction,
  updateTransactionFields,
} from '../../lib/firestoreService';
import { formatCurrency, formatShortDate } from '../../lib/formatters';
import {
  ReconciliationItem,
  reconcileStatementAgainstLedger,
} from '../../lib/reconciliationEngine';
import {
  analyzeBankTextDocument,
  analyzeCsvDocument,
  analyzeSmsDocument,
  detectStatementFileFormat,
  extractStatementSummaryMetadata,
  formatFileSize,
  normalizeOcrStatementResponse,
  ParsedStatementRow,
  RawOcrStatementPayload,
  StatementSummaryMetadata,
  SupportedStatementFormat,
  validateImageFileSignature,
  validateParsedRow,
  validateStatementFileSize,
} from '../../lib/statementParser';
import { TRANSACTION_CATEGORIES, TransactionCategory } from '../../types/finance';
import { Button, Card, EmptyState, SummaryStatCard } from '../ui/Primitives';

type DiffTab =
  | 'missing'
  | 'discrepancy'
  | 'date_mismatch'
  | 'type_mismatch'
  | 'duplicates'
  | 'matched'
  | 'extra';

type ProcessingStage = 'idle' | 'uploading' | 'extracting' | 'normalizing' | 'ready' | 'failed';

export function ReconciliationPage() {
  const { user, profile, transactions, categoryRules, reconciliationLogs } = useFinance();
  const currency = profile?.currency ?? 'INR';
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isProcessingRef = useRef<boolean>(false);

  const [fileName, setFileName] = useState<string>('');
  const [uploadedFileInfo, setUploadedFileInfo] = useState<{
    name: string;
    format: SupportedStatementFormat;
    sizeBytes: number;
    optimizedBytes?: number;
    fingerprint: string;
  } | null>(null);
  const [duplicateWarningFile, setDuplicateWarningFile] = useState<File | null>(null);
  const [pendingRetryFile, setPendingRetryFile] = useState<File | null>(null);
  const [errorRetryable, setErrorRetryable] = useState<boolean>(false);
  const lastUploadedFingerprintRef = useRef<string | null>(null);

  const [statementRows, setStatementRows] = useState<ParsedStatementRow[]>([]);
  const [metadata, setMetadata] = useState<StatementSummaryMetadata | undefined>(undefined);
  const [ocrPreviewRows, setOcrPreviewRows] = useState<ParsedStatementRow[] | null>(null);
  const [ocrMetadata, setOcrMetadata] = useState<StatementSummaryMetadata | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<DiffTab>('missing');
  const [loading, setLoading] = useState(false);
  const [ocrStage, setOcrStage] = useState<ProcessingStage>('idle');
  const [progressNote, setProgressNote] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reviewedIds, setReviewedIds] = useState<Set<string>>(new Set());
  const [savingLog, setSavingLog] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const report = useMemo(() => {
    if (statementRows.length === 0) return null;
    return reconcileStatementAgainstLedger(statementRows, transactions, metadata);
  }, [statementRows, transactions, metadata]);

  const learnedRulesPayload = useMemo(
    () =>
      categoryRules.map((r) => ({
        merchantPattern: r.merchantPattern,
        category: r.category,
      })),
    [categoryRules]
  );

  const pickDefaultTab = (rows: ParsedStatementRow[], meta?: StatementSummaryMetadata) => {
    const check = reconcileStatementAgainstLedger(rows, transactions, meta);
    if (check.missingInLedger.length > 0) setActiveTab('missing');
    else if (check.amountDiscrepancies.length > 0) setActiveTab('discrepancy');
    else if (check.dateMismatches.length > 0) setActiveTab('date_mismatch');
    else if (check.typeMismatches.length > 0) setActiveTab('type_mismatch');
    else if (check.duplicatesInLedger.length > 0) setActiveTab('duplicates');
    else setActiveTab('matched');
  };

  const loadAndOptimizeImage = (
    file: File,
    detectedFormat: 'png' | 'jpeg'
  ): Promise<{
    width: number;
    height: number;
    blob: Blob;
    mimeType: 'image/png' | 'image/jpeg';
    wasOptimized: boolean;
  }> =>
    new Promise((resolve, reject) => {
      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const width = img.naturalWidth;
        const height = img.naturalHeight;
        if (width < 80 || height < 80) {
          URL.revokeObjectURL(objectUrl);
          reject(
            new Error(
              `Image resolution (${width}×${height}px) is too low to read bank statement transactions reliably.`
            )
          );
          return;
        }

        const originalMime: 'image/png' | 'image/jpeg' =
          detectedFormat === 'png' ? 'image/png' : 'image/jpeg';

        // Avoid unnecessary re-encoding if image is already compact and within OCR bounds
        const maxEdge = Math.max(width, height);
        if (file.size <= 450 * 1024 && maxEdge <= 1800) {
          URL.revokeObjectURL(objectUrl);
          resolve({
            width,
            height,
            blob: file,
            mimeType: originalMime,
            wasOptimized: false,
          });
          return;
        }

        try {
          const targetMaxEdge = 1800;
          const scale = maxEdge > targetMaxEdge ? targetMaxEdge / maxEdge : 1;
          const targetW = Math.max(80, Math.round(width * scale));
          const targetH = Math.max(80, Math.round(height * scale));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            resolve({
              width,
              height,
              blob: file,
              mimeType: originalMime,
              wasOptimized: false,
            });
            return;
          }

          // White background removes alpha overhead on PNG screenshots for sharper OCR
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          URL.revokeObjectURL(objectUrl);

          canvas.toBlob(
            (optimizedBlob) => {
              canvas.width = 0;
              canvas.height = 0;
              if (optimizedBlob && optimizedBlob.size > 64 && optimizedBlob.size < file.size) {
                resolve({
                  width: targetW,
                  height: targetH,
                  blob: optimizedBlob,
                  mimeType: 'image/jpeg',
                  wasOptimized: true,
                });
              } else {
                resolve({
                  width,
                  height,
                  blob: file,
                  mimeType: originalMime,
                  wasOptimized: false,
                });
              }
            },
            'image/jpeg',
            0.86
          );
        } catch {
          URL.revokeObjectURL(objectUrl);
          resolve({
            width,
            height,
            blob: file,
            mimeType: originalMime,
            wasOptimized: false,
          });
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('The image file appears corrupted or cannot be decoded by your browser.'));
      };
      img.src = objectUrl;
    });

  const readBlobAsBase64 = (blob: Blob, onProgress: (pct: number) => void): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(Math.round((ev.loaded / ev.total) * 100));
        }
      };
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Unable to read image bytes from disk.'));
      reader.readAsDataURL(blob);
    });

  const handleFileUpload = async (file: File, allowDuplicateReprocess = false) => {
    // Prevent duplicate concurrent submissions while an upload/OCR request is in flight
    if (isProcessingRef.current) {
      return;
    }

    const detectedFormat = detectStatementFileFormat(file.name, file.type);
    const fingerprint = `${file.name}|${file.size}|${file.lastModified}`;

    if (
      !allowDuplicateReprocess &&
      lastUploadedFingerprintRef.current === fingerprint &&
      (statementRows.length > 0 || (ocrPreviewRows && ocrPreviewRows.length > 0))
    ) {
      setDuplicateWarningFile(file);
      setActionNotice(null);
      setError(null);
      return;
    }

    setDuplicateWarningFile(null);
    setError(null);
    setErrorRetryable(false);
    setActionNotice(null);
    setReviewedIds(new Set());
    setStatementRows([]);
    setOcrPreviewRows(null);
    setOcrMetadata(undefined);
    setMetadata(undefined);
    setFileName(file.name);

    if (!detectedFormat) {
      setUploadedFileInfo(null);
      setPendingRetryFile(null);
      setOcrStage('failed');
      setError('Unsupported file format. Please upload a .csv, .pdf, .txt, .png, .jpg, or .jpeg bank statement.');
      return;
    }

    setUploadedFileInfo({
      name: file.name,
      format: detectedFormat,
      sizeBytes: file.size,
      fingerprint,
    });

    const sizeCheck = validateStatementFileSize(file.size, detectedFormat);
    if (!sizeCheck.valid) {
      setPendingRetryFile(null);
      setOcrStage('failed');
      setError(sizeCheck.reason || 'Invalid file size.');
      return;
    }

    isProcessingRef.current = true;
    setLoading(true);
    setOcrStage('uploading');
    setUploadProgress(12);
    setProgressNote(`Uploading & validating ${file.name} (${detectedFormat.toUpperCase()})...`);

    try {
      if (detectedFormat === 'csv' || detectedFormat === 'txt') {
        setOcrStage('extracting');
        setUploadProgress(45);
        setProgressNote(`Extracting ${detectedFormat.toUpperCase()} statement rows...`);
        const textContent = await file.text();
        const extractedMeta = extractStatementSummaryMetadata(textContent);
        setMetadata(extractedMeta);
        setOcrStage('normalizing');
        setUploadProgress(80);
        setProgressNote('Normalizing rows against ClearBalance rules...');

        const csvRes = analyzeCsvDocument(textContent, learnedRulesPayload);
        if (csvRes.rows.length > 0) {
          setStatementRows(csvRes.rows);
          pickDefaultTab(csvRes.rows, extractedMeta);
          lastUploadedFingerprintRef.current = fingerprint;
          setPendingRetryFile(null);
          setOcrStage('ready');
          setUploadProgress(100);
          setProgressNote(`Reconciled ${csvRes.rows.length} CSV statement rows against ledger.`);
          return;
        }

        if (detectedFormat === 'txt') {
          const textRes = analyzeBankTextDocument(textContent, learnedRulesPayload);
          if (textRes.rows.length > 0) {
            setStatementRows(textRes.rows);
            setMetadata(textRes.metadata);
            pickDefaultTab(textRes.rows, textRes.metadata);
            lastUploadedFingerprintRef.current = fingerprint;
            setPendingRetryFile(null);
            setOcrStage('ready');
            setUploadProgress(100);
            setProgressNote(`Reconciled ${textRes.rows.length} text statement rows against ledger.`);
            return;
          }
          const smsRes = analyzeSmsDocument(textContent, learnedRulesPayload);
          if (smsRes.rows.length > 0) {
            setStatementRows(smsRes.rows);
            pickDefaultTab(smsRes.rows, extractedMeta);
            lastUploadedFingerprintRef.current = fingerprint;
            setPendingRetryFile(null);
            setOcrStage('ready');
            setUploadProgress(100);
            setProgressNote(`Reconciled ${smsRes.rows.length} alert entries against ledger.`);
            return;
          }
        }

        setOcrStage('failed');
        setError(csvRes.rejectionReason || 'No valid bank statement rows detected in this file.');
        return;
      }

      if (detectedFormat === 'png' || detectedFormat === 'jpeg') {
        const headerBytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
        const sigCheck = validateImageFileSignature(headerBytes, detectedFormat);
        if (!sigCheck.valid) {
          setPendingRetryFile(null);
          setOcrStage('failed');
          setError(sigCheck.reason || 'Invalid or corrupted image file.');
          return;
        }

        // Preserve original File reference until OCR succeeds so temporary errors can retry without re-uploading
        setPendingRetryFile(file);
        setOcrStage('uploading');
        setUploadProgress(22);
        setProgressNote('Uploading & optimizing image for fast OCR...');

        const optimized = await loadAndOptimizeImage(file, detectedFormat);
        if (optimized.wasOptimized) {
          setUploadedFileInfo({
            name: file.name,
            format: detectedFormat,
            sizeBytes: file.size,
            optimizedBytes: optimized.blob.size,
            fingerprint,
          });
        }

        let base64Payload: string | null = await readBlobAsBase64(optimized.blob, (pct) => {
          setUploadProgress(22 + Math.round(pct * 0.2));
        });

        setOcrStage('extracting');
        setUploadProgress(55);
        setProgressNote('Extracting transactions via Gemini Vision OCR (with automatic fallback)...');

        let aiRes: RawOcrStatementPayload;
        try {
          aiRes = await apiPost<RawOcrStatementPayload>(
            '/api/ai/parse-statement',
            {
              fileBase64: base64Payload,
              mimeType: optimized.mimeType,
              sourceType: 'image',
              extractionOnly: true,
            },
            { timeoutMs: 115000 }
          );
        } finally {
          // Do not retain base64 payload in memory after extraction call completes
          base64Payload = null;
        }

        setOcrStage('normalizing');
        setUploadProgress(88);
        setProgressNote('Normalizing extracted dates, amounts & category rules...');

        const normalized = normalizeOcrStatementResponse(aiRes, learnedRulesPayload);
        if (!normalized.isFinancialDocument || normalized.rows.length === 0) {
          setPendingRetryFile(null);
          setOcrStage('failed');
          setError(
            normalized.rejectionReason ||
              'Could not extract valid bank statement transactions from this image. Try a clearer, well-lit photo or export PDF/CSV.'
          );
          return;
        }

        setOcrPreviewRows(normalized.rows);
        setOcrMetadata(normalized.metadata);
        lastUploadedFingerprintRef.current = fingerprint;
        setPendingRetryFile(null);
        setOcrStage('ready');
        setUploadProgress(100);
        setProgressNote('Ready for Review');
        const uncertainCount = normalized.rows.filter(
          (r) => (r.uncertainFields && r.uncertainFields.length > 0) || r.confidence < 80 || validateParsedRow(r) !== null
        ).length;
        setActionNotice(
          `Ready for Review: extracted and normalized ${normalized.rows.length} transaction(s) from ${detectedFormat.toUpperCase()} image.${
            uncertainCount > 0
              ? ` ${uncertainCount} row(s) are flagged for your review before reconciliation.`
              : ' Verify the preview below and click Confirm & Reconcile Transactions.'
          }`
        );
        return;
      }

      // PDF handling via unpdf first, AI fallback for complex layout
      setOcrStage('extracting');
      setUploadProgress(35);
      setProgressNote('Extracting text from PDF statement...');
      const bytes = new Uint8Array(await file.arrayBuffer());
      let pdfText = '';
      try {
        const pdf = await getDocumentProxy(bytes.slice());
        const res = await extractText(pdf, { mergePages: true });
        pdfText = typeof res?.text === 'string' ? res.text : '';
      } catch {
        pdfText = '';
      }

      if (pdfText.trim().length < 60) {
        setOcrStage('failed');
        setError(
          'Could not extract selectable text from this PDF. Export a digital PDF/CSV or upload a clear PNG/JPG screenshot of the statement.'
        );
        return;
      }

      const pdfMeta = extractStatementSummaryMetadata(pdfText);
      setMetadata(pdfMeta);
      setOcrStage('normalizing');
      setUploadProgress(65);
      setProgressNote('Normalizing PDF transaction rows...');

      const det = analyzeBankTextDocument(pdfText, learnedRulesPayload);
      if (det.rows.length > 0) {
        setStatementRows(det.rows);
        pickDefaultTab(det.rows, pdfMeta);
        lastUploadedFingerprintRef.current = fingerprint;
        setPendingRetryFile(null);
        setOcrStage('ready');
        setUploadProgress(100);
        setProgressNote(`Reconciled ${det.rows.length} PDF rows against ledger.`);
        return;
      }

      setProgressNote('Extracting statement layout with Gemini financial parser...');
      setPendingRetryFile(file);
      const aiRes = await apiPost<{
        isFinancialDocument?: boolean;
        rejectionReason?: string;
        transactions: ParsedStatementRow[];
      }>(
        '/api/ai/parse-statement',
        {
          textContent: pdfText.slice(0, 32000),
          sourceType: 'pdf',
          learnedRules: learnedRulesPayload,
        },
        { timeoutMs: 85000 }
      );

      if (aiRes.isFinancialDocument === false || !aiRes.transactions || aiRes.transactions.length === 0) {
        setPendingRetryFile(null);
        setOcrStage('failed');
        setError(aiRes.rejectionReason || 'No valid transaction rows detected in this PDF statement.');
        return;
      }

      setStatementRows(aiRes.transactions);
      pickDefaultTab(aiRes.transactions, pdfMeta);
      lastUploadedFingerprintRef.current = fingerprint;
      setPendingRetryFile(null);
      setOcrStage('ready');
      setUploadProgress(100);
      setProgressNote(`Reconciled ${aiRes.transactions.length} extracted PDF rows against ledger.`);
    } catch (err) {
      setOcrStage('failed');
      if (err instanceof ApiError) {
        setErrorRetryable(err.retryable);
        setError(
          err.retryable
            ? `${err.message} Your file is still loaded — click "Retry Extraction" without re-uploading.`
            : `${err.message} (HTTP ${err.status})`
        );
      } else {
        setErrorRetryable(false);
        setError(err instanceof Error ? err.message : 'Unable to parse uploaded statement.');
      }
    } finally {
      isProcessingRef.current = false;
      setLoading(false);
    }
  };

  const handleUpdateOcrRow = (index: number, patch: Partial<ParsedStatementRow>) => {
    setOcrPreviewRows((prev) => {
      if (!prev) return prev;
      return prev.map((row, idx) => {
        if (idx !== index) return row;
        const next: ParsedStatementRow = { ...row, ...patch };
        if (patch.amount !== undefined) {
          if (next.type === 'income') {
            next.credit = patch.amount;
            next.debit = 0;
          } else {
            next.debit = patch.amount;
            next.credit = 0;
          }
        }
        if (patch.type !== undefined) {
          if (patch.type === 'income') {
            next.credit = next.amount;
            next.debit = 0;
          } else {
            next.debit = next.amount;
            next.credit = 0;
          }
        }
        return next;
      });
    });
  };

  const handleRemoveOcrRow = (index: number) => {
    setOcrPreviewRows((prev) => {
      if (!prev) return prev;
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleAddEmptyOcrRow = () => {
    setOcrPreviewRows((prev) => [
      ...(prev ?? []),
      {
        merchant: '',
        date: '',
        amount: 0,
        debit: 0,
        credit: 0,
        type: 'expense',
        category: 'Other',
        confidence: 100,
        isRecurring: false,
        notes: 'Manually added to OCR preview',
        uncertainFields: ['date', 'merchant', 'amount'],
        uncertainNote: 'Fill in transaction details before reconciling.',
      },
    ]);
  };

  const handleConfirmOcrPreview = () => {
    if (!ocrPreviewRows || ocrPreviewRows.length === 0) {
      setError('No extracted rows remain to reconcile.');
      return;
    }
    setError(null);
    for (let i = 0; i < ocrPreviewRows.length; i++) {
      const validationError = validateParsedRow(ocrPreviewRows[i]);
      if (validationError) {
        setError(`Row ${i + 1}: ${validationError}. Correct or remove the row before reconciling.`);
        return;
      }
    }
    const confirmedRows = ocrPreviewRows.map((row) => ({
      ...row,
      merchant: row.merchant.trim(),
      amount: Number(row.amount.toFixed(2)),
    }));
    setMetadata(ocrMetadata);
    setStatementRows(confirmedRows);
    setOcrPreviewRows(null);
    pickDefaultTab(confirmedRows, ocrMetadata);
    setActionNotice(`Reconciled ${confirmedRows.length} reviewed image statement transaction(s) against your ledger.`);
  };

  const handleAddMissing = async (item: ReconciliationItem) => {
    if (!user) return;
    setBusyKey(item.id);
    setActionNotice(null);
    setError(null);
    try {
      const r = item.statementRow;
      const ledgerSource =
        uploadedFileInfo?.format === 'pdf'
          ? 'pdf'
          : uploadedFileInfo?.format === 'csv' || uploadedFileInfo?.format === 'txt'
            ? 'csv'
            : 'manual';
      await addTransaction(user.uid, {
        merchant: r.merchant,
        amount: r.amount,
        type: r.type,
        category: r.category,
        date: r.date,
        confidence: r.confidence,
        source: ledgerSource,
        notes: r.notes || `Added via statement reconciliation (${fileName})`,
        reference: r.reference,
        isRecurring: r.isRecurring,
      });
      setActionNotice(`Added "${r.merchant}" (${formatCurrency(r.amount, currency)}) to your ClearBalance ledger.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add transaction.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateLedgerField = async (
    item: ReconciliationItem,
    patch: { amount?: number; date?: string; type?: 'income' | 'expense' },
    label: string
  ) => {
    if (!user || item.ledgerMatches.length === 0) return;
    const target = item.ledgerMatches[0];
    setBusyKey(item.id);
    setActionNotice(null);
    setError(null);
    try {
      await updateTransactionFields(user.uid, target.id, patch);
      setActionNotice(`Updated "${target.merchant}" ${label} to match bank statement.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ledger transaction.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteDuplicate = async (txId: string, merchant: string) => {
    if (!user) return;
    setBusyKey(txId);
    setActionNotice(null);
    setError(null);
    try {
      await deleteTransaction(user.uid, txId);
      setActionNotice(`Removed duplicate ledger entry "${merchant}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete duplicate entry.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkReviewed = (itemId: string) => {
    setReviewedIds((prev) => {
      const next = new Set(prev);
      next.add(itemId);
      return next;
    });
  };

  const handleSaveAuditLog = async () => {
    if (!user || !report) return;
    setSavingLog(true);
    setError(null);
    try {
      const discrepancyCount =
        report.amountDiscrepancies.length +
        report.dateMismatches.length +
        report.typeMismatches.length;

      await addReconciliationLog(user.uid, {
        fileName: fileName || 'Bank Statement Reconciliation',
        statementPeriod: report.balanceSummary.statementPeriod,
        openingBalance: report.balanceSummary.openingBalance,
        closingBalance: report.balanceSummary.closingBalance,
        matchedCount: report.matched.length,
        missingCount: report.missingInLedger.length,
        duplicateCount: report.duplicatesInLedger.length,
        discrepancyCount,
        summaryNote: `${report.matched.length} matched · ${report.missingInLedger.length} missing · ${discrepancyCount} discrepancies · ${report.duplicatesInLedger.length} duplicate groups`,
      });
      setActionNotice('Saved reconciliation audit log to your persistent account history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reconciliation audit log.');
    } finally {
      setSavingLog(false);
    }
  };

  const tabs: Array<{ id: DiffTab; label: string; count: number }> = report
    ? [
        { id: 'missing', label: 'Missing in Ledger', count: report.missingInLedger.length },
        { id: 'discrepancy', label: 'Amount Diff', count: report.amountDiscrepancies.length },
        { id: 'date_mismatch', label: 'Date Shift', count: report.dateMismatches.length },
        { id: 'type_mismatch', label: 'Type Mismatch', count: report.typeMismatches.length },
        { id: 'duplicates', label: 'Duplicates', count: report.duplicatesInLedger.length },
        { id: 'matched', label: 'Matched', count: report.matched.length },
        { id: 'extra', label: 'Extra in Ledger', count: report.extraLedgerEntries.length },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Upload Card */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="w-5 h-5 text-[#6E8F53]" />
              <h2 className="text-lg font-bold text-[#3B281B]">
                Bank Statement Reconciliation
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#6B5342] mt-1 max-w-3xl leading-relaxed">
              Upload a CSV, PDF, TXT, or statement image (PNG, JPG, JPEG) to compare every row against your ClearBalance ledger. ClearBalance highlights discrepancies without modifying your records until you confirm each action.
            </p>
          </div>

          {report && (
            <Button variant="walnut" size="sm" onClick={handleSaveAuditLog} disabled={savingLog}>
              {savingLog ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving Audit Log...
                </>
              ) : (
                <>
                  <FileCheck2 className="w-3.5 h-3.5" />
                  Save Audit Log
                </>
              )}
            </Button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.pdf,.txt,.png,.jpg,.jpeg,text/csv,application/pdf,text/plain,image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFileUpload(f);
            e.currentTarget.value = '';
          }}
        />

        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!loading) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (loading) return;
            const f = e.dataTransfer.files?.[0];
            if (f) handleFileUpload(f);
          }}
          onClick={() => {
            if (!loading) fileInputRef.current?.click();
          }}
          className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors ${
            loading
              ? 'border-[#D4C7B1] bg-[#F3EDE0] cursor-wait opacity-90'
              : dragOver
                ? 'border-[#87A96B] bg-[#E8EFE1] cursor-pointer'
                : 'border-[#D4C7B1] bg-[#F3EDE0]/70 hover:border-[#87A96B] cursor-pointer'
          }`}
        >
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-xs text-[#5A3E2B] max-w-lg mx-auto">
              <Loader2 className="w-6 h-6 animate-spin text-[#6E8F53]" />
              <span className="font-semibold">{progressNote || 'Processing statement...'}</span>
              <div className="w-full h-1.5 rounded-full bg-[#E1D7C5] overflow-hidden mt-1">
                <div
                  className="h-full bg-[#6E8F53] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(8, uploadProgress))}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] font-medium">
                {(['uploading', 'extracting', 'normalizing', 'ready'] as const).map((step, i) => {
                  const labels: Record<typeof step, string> = {
                    uploading: '1. Uploading',
                    extracting: '2. Extracting',
                    normalizing: '3. Normalizing',
                    ready: '4. Ready for Review',
                  };
                  const stageOrder = ['uploading', 'extracting', 'normalizing', 'ready'];
                  const currentIdx = stageOrder.indexOf(ocrStage);
                  const isDone = currentIdx > i;
                  const isCurrent = currentIdx === i;
                  return (
                    <span
                      key={step}
                      className={`px-2 py-0.5 rounded-md ${
                        isCurrent
                          ? 'bg-[#5A3E2B] text-[#FAF6EC]'
                          : isDone
                            ? 'bg-[#E4EEDB] text-[#3F592B]'
                            : 'bg-[#E9E0CE] text-[#7D6857]'
                      }`}
                    >
                      {labels[step]}
                    </span>
                  );
                })}
                <span className="text-[#7D6857] tabular-nums ml-1">{uploadProgress}%</span>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <UploadCloud className="w-7 h-7 text-[#5A3E2B]" />
              <p className="text-sm font-semibold text-[#3B281B]">
                {fileName
                  ? `Loaded: ${fileName} — click or drop another statement`
                  : 'Drop CSV, PDF, TXT, PNG, JPG, or JPEG bank statement here to reconcile'}
              </p>
              <p className="text-xs text-[#7D6857]">
                Supported: CSV, PDF, TXT, PNG, JPG, JPEG · Matches by reference number, exact date + amount, and ±3-day fuzzy window · Read-only until confirmed
              </p>
            </div>
          )}
        </div>

        {uploadedFileInfo && (
          <div className="mt-3 px-3.5 py-2.5 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-[#3B281B]">
              <FileImage className="w-4 h-4 text-[#6E8F53]" />
              <span className="font-semibold truncate max-w-[240px] sm:max-w-md">{uploadedFileInfo.name}</span>
              <span className="px-2 py-0.5 rounded-md bg-[#E1D7C5] text-[#5A3E2B] font-bold uppercase text-[11px]">
                {uploadedFileInfo.format}
              </span>
              <span className="text-[#7D6857] tabular-nums">
                {formatFileSize(uploadedFileInfo.sizeBytes)}
                {uploadedFileInfo.optimizedBytes
                  ? ` → ${formatFileSize(uploadedFileInfo.optimizedBytes)} optimized`
                  : ''}
              </span>
            </div>
            {progressNote && !loading && (
              <span className={ocrStage === 'failed' ? 'text-[#B4532A] font-medium' : 'text-[#5A7B41] font-medium'}>
                {ocrStage === 'ready' ? 'Ready for Review' : progressNote}
              </span>
            )}
          </div>
        )}

        {duplicateWarningFile && (
          <div className="mt-3 p-3.5 rounded-xl bg-[#F6E9D2] border border-[#D5A75E] text-xs text-[#6B420B] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Duplicate file detected:</strong> "{duplicateWarningFile.name}" ({formatFileSize(duplicateWarningFile.size)}) matches your most recently loaded statement. Re-running will only refresh comparison without modifying ledger records.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDuplicateWarningFile(null)}
              >
                Keep Current
              </Button>
              <Button
                variant="walnut"
                size="sm"
                onClick={() => {
                  const target = duplicateWarningFile;
                  setDuplicateWarningFile(null);
                  if (target) handleFileUpload(target, true);
                }}
              >
                Re-process File
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3 p-3.5 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs text-[#7D2B1D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <FileWarning className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {pendingRetryFile && errorRetryable && !loading && (
              <Button
                variant="walnut"
                size="sm"
                className="shrink-0"
                onClick={() => handleFileUpload(pendingRetryFile, true)}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Extraction
              </Button>
            )}
          </div>
        )}

        {actionNotice && (
          <div className="mt-3 p-3.5 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}
      </Card>

      {/* OCR Extraction Review & Preview Table (for PNG/JPG/JPEG uploads before reconciliation) */}
      {ocrPreviewRows !== null && (
        <Card>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#3B281B]">
                  Review OCR Extracted Transactions ({ocrPreviewRows.length})
                </h3>
                {ocrMetadata?.imageQuality && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                      ocrMetadata.imageQuality === 'clear'
                        ? 'bg-[#E4EEDB] text-[#3F592B]'
                        : ocrMetadata.imageQuality === 'fair'
                          ? 'bg-[#F6E9D2] text-[#8E5311]'
                          : 'bg-[#F9E4DF] text-[#7D2B1D]'
                    }`}
                  >
                    Scan Quality: {ocrMetadata.imageQuality.replace('_', ' ')}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B5342] mt-1">
                Verify or edit extracted dates, descriptions, debit/credit amounts, and reference numbers before running reconciliation. Uncertain OCR fields are highlighted.
              </p>
              {ocrMetadata?.imageQualityNote && (
                <p className="text-xs text-[#8E5311] mt-1">
                  OCR Note: {ocrMetadata.imageQualityNote}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button variant="secondary" size="sm" onClick={handleAddEmptyOcrRow}>
                <PlusCircle className="w-3.5 h-3.5" />
                Add Row
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setOcrPreviewRows(null);
                  setOcrMetadata(undefined);
                  setActionNotice(null);
                }}
              >
                Discard Preview
              </Button>
              <Button variant="primary" size="sm" onClick={handleConfirmOcrPreview}>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confirm & Reconcile Transactions
              </Button>
            </div>
          </div>

          {ocrMetadata &&
            (ocrMetadata.openingBalance !== undefined ||
              ocrMetadata.closingBalance !== undefined ||
              ocrMetadata.availableBalance !== undefined ||
              ocrMetadata.statementPeriod) && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4 text-xs tabular-nums">
                {ocrMetadata.statementPeriod && (
                  <div className="p-2.5 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                    <p className="text-[#7D6857]">Statement Period</p>
                    <p className="font-bold text-[#3B281B] mt-0.5">{ocrMetadata.statementPeriod}</p>
                  </div>
                )}
                {ocrMetadata.openingBalance !== undefined && (
                  <div className="p-2.5 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                    <p className="text-[#7D6857]">Opening Balance</p>
                    <p className="font-bold text-[#3B281B] mt-0.5">
                      {formatCurrency(ocrMetadata.openingBalance, currency)}
                    </p>
                  </div>
                )}
                {ocrMetadata.closingBalance !== undefined && (
                  <div className="p-2.5 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                    <p className="text-[#7D6857]">Closing Balance</p>
                    <p className="font-bold text-[#3B281B] mt-0.5">
                      {formatCurrency(ocrMetadata.closingBalance, currency)}
                    </p>
                  </div>
                )}
                {ocrMetadata.availableBalance !== undefined && (
                  <div className="p-2.5 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                    <p className="text-[#7D6857]">Available Balance</p>
                    <p className="font-bold text-[#5A7B41] mt-0.5">
                      {formatCurrency(ocrMetadata.availableBalance, currency)}
                    </p>
                  </div>
                )}
              </div>
            )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E1D7C5] text-[#6B5342]">
                  <th className="py-2 pr-2 font-semibold">Status</th>
                  <th className="py-2 pr-2 font-semibold">Date</th>
                  <th className="py-2 pr-2 font-semibold">Description / Payee</th>
                  <th className="py-2 pr-2 font-semibold">Debit / Credit</th>
                  <th className="py-2 pr-2 font-semibold">Amount</th>
                  <th className="py-2 pr-2 font-semibold">Reference No.</th>
                  <th className="py-2 pr-2 font-semibold">Avail. Bal</th>
                  <th className="py-2 pr-2 font-semibold">Category</th>
                  <th className="py-2 font-semibold text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D3]">
                {ocrPreviewRows.map((row, idx) => {
                  const rowError = validateParsedRow(row);
                  const hasUncertain =
                    Boolean(rowError) ||
                    (row.uncertainFields && row.uncertainFields.length > 0) ||
                    row.confidence < 80;
                  const uncertainFields = new Set(row.uncertainFields ?? []);

                  return (
                    <tr
                      key={`ocr_preview_${idx}`}
                      className={hasUncertain ? 'bg-[#FDF5E7]' : 'bg-transparent'}
                    >
                      <td className="py-2 pr-2 align-top whitespace-nowrap">
                        {hasUncertain ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F6E9D2] text-[#8E5311] font-semibold">
                              <AlertTriangle className="w-3 h-3" />
                              Verify ({row.confidence}%)
                            </span>
                            {(rowError || row.uncertainNote) && (
                              <p className="text-[11px] text-[#8E5311] max-w-[160px] whitespace-normal">
                                {rowError || row.uncertainNote}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#E4EEDB] text-[#3F592B] font-semibold">
                            <Check className="w-3 h-3" />
                            {row.confidence}%
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <input
                          type="text"
                          value={row.date}
                          placeholder="YYYY-MM-DD"
                          onChange={(e) => handleUpdateOcrRow(idx, { date: e.target.value.trim() })}
                          className={`w-28 px-2 py-1 rounded-lg border text-xs tabular-nums bg-[#FAF6EC] text-[#3B281B] ${
                            uncertainFields.has('date') || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
                              ? 'border-[#D5851F]'
                              : 'border-[#D4C7B1]'
                          }`}
                        />
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <input
                          type="text"
                          value={row.merchant}
                          placeholder="Transaction description"
                          onChange={(e) => handleUpdateOcrRow(idx, { merchant: e.target.value })}
                          className={`w-44 sm:w-56 px-2 py-1 rounded-lg border text-xs bg-[#FAF6EC] text-[#3B281B] ${
                            uncertainFields.has('merchant') || !row.merchant.trim()
                              ? 'border-[#D5851F]'
                              : 'border-[#D4C7B1]'
                          }`}
                        />
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <select
                          value={row.type}
                          onChange={(e) =>
                            handleUpdateOcrRow(idx, {
                              type: e.target.value === 'income' ? 'income' : 'expense',
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-[#D4C7B1] bg-[#FAF6EC] text-xs text-[#3B281B]"
                        >
                          <option value="expense">Debit (Out)</option>
                          <option value="income">Credit (In)</option>
                        </select>
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={row.amount || ''}
                          onChange={(e) =>
                            handleUpdateOcrRow(idx, {
                              amount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className={`w-24 px-2 py-1 rounded-lg border text-xs tabular-nums bg-[#FAF6EC] text-[#3B281B] ${
                            uncertainFields.has('amount') || row.amount <= 0
                              ? 'border-[#D5851F]'
                              : 'border-[#D4C7B1]'
                          }`}
                        />
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <input
                          type="text"
                          value={row.reference ?? ''}
                          placeholder="Optional"
                          onChange={(e) => handleUpdateOcrRow(idx, { reference: e.target.value })}
                          className={`w-28 px-2 py-1 rounded-lg border text-xs bg-[#FAF6EC] text-[#3B281B] ${
                            uncertainFields.has('reference') ? 'border-[#D5851F]' : 'border-[#D4C7B1]'
                          }`}
                        />
                      </td>
                      <td className="py-2 pr-2 align-top tabular-nums text-[#6B5342] whitespace-nowrap">
                        {row.availableBalance !== undefined
                          ? formatCurrency(row.availableBalance, currency)
                          : '—'}
                      </td>
                      <td className="py-2 pr-2 align-top">
                        <select
                          value={row.category}
                          onChange={(e) =>
                            handleUpdateOcrRow(idx, {
                              category: e.target.value as TransactionCategory,
                            })
                          }
                          className="px-2 py-1 rounded-lg border border-[#D4C7B1] bg-[#FAF6EC] text-xs text-[#3B281B]"
                        >
                          {TRANSACTION_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 align-top text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveOcrRow(idx)}
                          title="Remove row"
                          className="p-1.5 rounded-lg text-[#B4532A] hover:bg-[#F9E4DF] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Reconciliation Report */}
      {report && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <SummaryStatCard
              title="Matched Entries"
              value={String(report.matched.length)}
              subtitle={`Out of ${report.items.length} statement row(s)`}
              subtitleTone="positive"
              iconBg="#7D9A62"
              accent="sage"
              icon={<CheckCircle2 className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Missing in Ledger"
              value={String(report.missingInLedger.length)}
              subtitle="Present on bank statement only"
              subtitleTone={report.missingInLedger.length > 0 ? 'warning' : 'positive'}
              iconBg="#D5851F"
              accent="amber"
              icon={<PlusCircle className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Amount / Date / Type Diff"
              value={String(
                report.amountDiscrepancies.length +
                  report.dateMismatches.length +
                  report.typeMismatches.length
              )}
              subtitle={`${report.amountDiscrepancies.length} amt · ${report.dateMismatches.length} date · ${report.typeMismatches.length} type`}
              subtitleTone={
                report.amountDiscrepancies.length +
                  report.dateMismatches.length +
                  report.typeMismatches.length >
                0
                  ? 'warning'
                  : 'positive'
              }
              iconBg="#B4532A"
              accent="terracotta"
              icon={<AlertTriangle className="w-5 h-5" />}
            />
            <SummaryStatCard
              title="Duplicate / Extra Ledger"
              value={String(report.duplicatesInLedger.length + report.extraLedgerEntries.length)}
              subtitle={`${report.duplicatesInLedger.length} dupes · ${report.extraLedgerEntries.length} extra in window`}
              subtitleTone={report.duplicatesInLedger.length > 0 ? 'warning' : 'neutral'}
              iconBg="#5A3E2B"
              accent="sage"
              icon={<RefreshCw className="w-5 h-5" />}
            />
          </div>

          {/* Statement Balance Check */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-bold text-[#3B281B]">
                Statement Totals & Balance Check · {report.balanceSummary.statementPeriod}
              </h3>
              {report.balanceSummary.hasMetadata && (
                <span
                  className={`px-2.5 py-0.5 rounded-lg text-xs font-semibold tabular-nums ${
                    Math.abs(report.balanceSummary.closingBalanceDelta) <= 1
                      ? 'bg-[#E4EEDB] text-[#3F592B]'
                      : 'bg-[#F6E9D2] text-[#8E5311]'
                  }`}
                >
                  Closing Delta: {formatCurrency(report.balanceSummary.closingBalanceDelta, currency)}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs tabular-nums">
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Statement Credits</p>
                <p className="font-bold text-[#5A7B41] text-sm mt-0.5">
                  {formatCurrency(report.balanceSummary.statementCredits, currency)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Statement Debits</p>
                <p className="font-bold text-[#B4532A] text-sm mt-0.5">
                  {formatCurrency(report.balanceSummary.statementDebits, currency)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Ledger Credits (Window)</p>
                <p className="font-bold text-[#3B281B] text-sm mt-0.5">
                  {formatCurrency(report.balanceSummary.ledgerCreditsInWindow, currency)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Ledger Debits (Window)</p>
                <p className="font-bold text-[#3B281B] text-sm mt-0.5">
                  {formatCurrency(report.balanceSummary.ledgerDebitsInWindow, currency)}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Opening Balance</p>
                <p className="font-bold text-[#3B281B] text-sm mt-0.5">
                  {report.balanceSummary.hasMetadata
                    ? formatCurrency(report.balanceSummary.openingBalance, currency)
                    : 'Not in header'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#E1D7C5]">
                <p className="text-[#7D6857]">Closing Balance</p>
                <p className="font-bold text-[#3B281B] text-sm mt-0.5">
                  {report.balanceSummary.hasMetadata
                    ? formatCurrency(report.balanceSummary.closingBalance, currency)
                    : metadata?.availableBalance !== undefined
                      ? formatCurrency(metadata.availableBalance, currency)
                      : 'Not in header'}
                </p>
              </div>
            </div>
            {metadata?.availableBalance !== undefined && (
              <p className="text-xs text-[#5A7B41] font-medium mt-2.5 tabular-nums">
                Detected Statement Available Balance: {formatCurrency(metadata.availableBalance, currency)}
              </p>
            )}
          </Card>

          {/* Segmented Diff Filter Tabs & Interactive Rows */}
          <Card>
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#EDE5D6] rounded-xl mb-4">
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    activeTab === tab.id
                      ? 'bg-[#5A3E2B] text-[#FAF6EC] shadow-xs'
                      : 'text-[#5A3E2B] hover:bg-[#FAF6EC]/70'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              ))}
            </div>

            {activeTab === 'extra' ? (
              report.extraLedgerEntries.length === 0 ? (
                <EmptyState
                  icon={<CheckCircle2 className="w-5 h-5 text-[#6E8F53]" />}
                  title="No extra ledger entries in period"
                  description="All ClearBalance transactions within this statement's date range matched a statement row."
                />
              ) : (
                <div className="divide-y divide-[#ECE3D3]">
                  {report.extraLedgerEntries.map((tx) => (
                    <div
                      key={tx.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#3B281B] truncate">{tx.merchant}</p>
                        <p className="text-xs text-[#6B5342] tabular-nums">
                          {formatShortDate(tx.date)} · {tx.category} · {tx.source.toUpperCase()} · {formatCurrency(tx.amount, currency)}
                        </p>
                      </div>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busyKey === tx.id}
                        onClick={() => handleDeleteDuplicate(tx.id, tx.merchant)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {busyKey === tx.id ? 'Removing...' : 'Remove Extra Entry'}
                      </Button>
                    </div>
                  ))}
                </div>
              )
            ) : (
              (() => {
                const list =
                  activeTab === 'missing'
                    ? report.missingInLedger
                    : activeTab === 'discrepancy'
                      ? report.amountDiscrepancies
                      : activeTab === 'date_mismatch'
                        ? report.dateMismatches
                        : activeTab === 'type_mismatch'
                          ? report.typeMismatches
                          : activeTab === 'duplicates'
                            ? report.duplicatesInLedger
                            : report.matched;

                if (list.length === 0) {
                  return (
                    <EmptyState
                      icon={<CheckCircle2 className="w-5 h-5 text-[#6E8F53]" />}
                      title="No items in this category"
                      description="Everything under this reconciliation check looks clean."
                    />
                  );
                }

                return (
                  <div className="divide-y divide-[#ECE3D3]">
                    {list.map((item) => {
                      const row = item.statementRow;
                      const isReviewed = reviewedIds.has(item.id);
                      const firstMatch = item.ledgerMatches[0];
                      return (
                        <div
                          key={item.id}
                          className={`py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                            isReviewed ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-bold text-[#3B281B]">
                                {row.merchant}
                              </span>
                              <span
                                className={`text-xs font-bold tabular-nums ${
                                  row.type === 'income' ? 'text-[#5A7B41]' : 'text-[#B4532A]'
                                }`}
                              >
                                {row.type === 'income' ? '+' : '-'}
                                {formatCurrency(row.amount, currency)}
                              </span>
                              <span className="text-xs text-[#7D6857] tabular-nums">
                                {formatShortDate(row.date)} · {row.category}
                              </span>
                              {isReviewed && (
                                <span className="px-2 py-0.5 rounded-lg bg-[#E4EEDB] text-[#3F592B] text-[11px] font-semibold">
                                  Reviewed
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#6B5342]">{item.note}</p>
                            {item.ledgerMatches.length > 0 && item.status !== 'duplicate_in_ledger' && firstMatch && (
                              <p className="text-[11px] text-[#7D6857] tabular-nums">
                                Ledger Entry: "{firstMatch.merchant}" · {formatShortDate(firstMatch.date)} ·{' '}
                                {formatCurrency(firstMatch.amount, currency)} ({firstMatch.type})
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {item.status === 'missing_in_ledger' && (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={busyKey === item.id}
                                onClick={() => handleAddMissing(item)}
                              >
                                <PlusCircle className="w-3.5 h-3.5" />
                                {busyKey === item.id ? 'Adding...' : 'Add Missing to Ledger'}
                              </Button>
                            )}

                            {item.status === 'amount_discrepancy' && firstMatch && (
                              <Button
                                variant="walnut"
                                size="sm"
                                disabled={busyKey === item.id}
                                onClick={() =>
                                  handleUpdateLedgerField(item, { amount: row.amount }, 'amount')
                                }
                              >
                                Update Ledger Amount
                              </Button>
                            )}

                            {item.status === 'date_mismatch' && firstMatch && (
                              <Button
                                variant="walnut"
                                size="sm"
                                disabled={busyKey === item.id}
                                onClick={() =>
                                  handleUpdateLedgerField(item, { date: row.date }, 'date')
                                }
                              >
                                Update Ledger Date
                              </Button>
                            )}

                            {item.status === 'type_mismatch' && firstMatch && (
                              <Button
                                variant="walnut"
                                size="sm"
                                disabled={busyKey === item.id}
                                onClick={() =>
                                  handleUpdateLedgerField(item, { type: row.type }, 'type')
                                }
                              >
                                Update Ledger Type
                              </Button>
                            )}

                            {item.status === 'duplicate_in_ledger' &&
                              item.ledgerMatches.slice(1).map((dupe) => (
                                <Button
                                  key={dupe.id}
                                  variant="danger"
                                  size="sm"
                                  disabled={busyKey === dupe.id}
                                  onClick={() => handleDeleteDuplicate(dupe.id, dupe.merchant)}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  {busyKey === dupe.id ? 'Deleting...' : 'Delete Duplicate'}
                                </Button>
                              ))}

                            {item.status !== 'matched' && !isReviewed && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => handleMarkReviewed(item.id)}
                              >
                                <Check className="w-3.5 h-3.5" />
                                Mark Reviewed
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()
            )}
          </Card>
        </>
      )}

      {/* Persistent Reconciliation Audit Logs */}
      <Card>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">
              Saved Reconciliation Audit History ({reconciliationLogs.length})
            </h3>
            <p className="text-xs text-[#6B5342]">
              Chronological audit records of verified statement reconciliations.
            </p>
          </div>
        </div>

        {reconciliationLogs.length === 0 ? (
          <p className="text-xs text-[#6B5342] py-4">
            No reconciliation audit logs saved yet. Upload a statement above and click "Save Audit Log" after reviewing discrepancies.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E1D7C5] text-[#6B5342]">
                  <th className="py-2 pr-3 font-semibold">Statement File</th>
                  <th className="py-2 pr-3 font-semibold">Period</th>
                  <th className="py-2 pr-3 font-semibold">Matched / Diffs</th>
                  <th className="py-2 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE3D3]">
                {reconciliationLogs.map((log) => (
                  <tr key={log.id} className="text-[#3B281B]">
                    <td className="py-2.5 pr-3 font-semibold">{log.fileName}</td>
                    <td className="py-2.5 pr-3 tabular-nums text-[#6B5342]">{log.statementPeriod}</td>
                    <td className="py-2.5 pr-3 tabular-nums">
                      {log.matchedCount} matched · {log.missingCount} missing · {log.discrepancyCount} diffs · {log.duplicateCount} dupes
                    </td>
                    <td className="py-2.5 text-[#6B5342]">{log.summaryNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
