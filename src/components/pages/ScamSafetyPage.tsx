import React, { useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { apiPost } from '../../lib/apiClient';
import { addScamCheck, deleteScamCheck } from '../../lib/firestoreService';
import { analyzeScamLocally, ScamAnalysisResult, ScamRiskLevel } from '../../lib/scamSafetyEngine';
import { Button, Card, EmptyState } from '../ui/Primitives';

const SAMPLE_PROMPTS = [
  {
    label: 'KYC Freeze Phishing SMS',
    text: 'URGENT: Your HDFC Bank KYC is expired today. Account will be blocked within 2 hours. Update PAN immediately at http://hdfc-kyc-verify.top/login?id=991',
  },
  {
    label: 'UPI Collect Refund Lure',
    text: 'Congratulations! You received cashback Rs 4,500 on upi://collect?pa=refunddesk@ybl&am=4500. Enter your UPI PIN now or install AnyDesk QuickSupport for instant credit.',
  },
  {
    label: 'Routine Bank Alert',
    text: 'Rs. 640.00 spent on HDFC Card XX4921 at Swiggy on 2026-04-10. If not done by you, check your official mobile banking app.',
  },
];

function riskBadgeStyle(level: ScamRiskLevel): string {
  switch (level) {
    case 'Critical':
      return 'bg-[#F7DDD8] border-[#C97565] text-[#7D2114]';
    case 'High':
      return 'bg-[#F9E4DF] border-[#D99B8C] text-[#943120]';
    case 'Medium':
      return 'bg-[#F6E9D2] border-[#E0C38E] text-[#8E5311]';
    default:
      return 'bg-[#E4EEDB] border-[#9BB983] text-[#3F592B]';
  }
}

export function ScamSafetyPage() {
  const { user, scamChecks } = useFinance();

  const [inputText, setInputText] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<ScamAnalysisResult | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed) {
      setError('Paste a suspicious SMS, WhatsApp message, payment prompt, or URL to inspect.');
      return;
    }

    setAnalyzing(true);
    setError(null);
    setSavedNotice(null);
    setFallbackNote(null);

    try {
      const apiRes = await apiPost<Omit<ScamAnalysisResult, 'analysisSource'>>('/api/ai/analyze-scam', {
        inputText: trimmed.slice(0, 4000),
      });

      const localCheck = analyzeScamLocally(trimmed);
      // Combine highest conservative severity between lexical guardrails and AI static assessment
      const rank: Record<ScamRiskLevel, number> = { Low: 1, Medium: 2, High: 3, Critical: 4 };
      const finalRisk =
        rank[localCheck.riskLevel] > rank[apiRes.riskLevel]
          ? localCheck.riskLevel
          : apiRes.riskLevel;

      const mergedIndicators = [...(apiRes.indicators ?? [])];
      for (const loc of localCheck.indicators) {
        if (!mergedIndicators.some((m) => m.label.toLowerCase() === loc.label.toLowerCase())) {
          mergedIndicators.push(loc);
        }
      }

      setResult({
        riskLevel: finalRisk,
        confidence: apiRes.confidence,
        indicators: mergedIndicators.slice(0, 8),
        explanation: apiRes.explanation,
        recommendedActions:
          apiRes.recommendedActions?.length > 0
            ? apiRes.recommendedActions
            : localCheck.recommendedActions,
        limitations:
          apiRes.limitations?.length > 0
            ? apiRes.limitations
            : localCheck.limitations,
        analysisSource: 'ai',
      });
    } catch {
      const localResult = analyzeScamLocally(trimmed);
      setResult(localResult);
      setFallbackNote(
        'AI inspection is temporarily unavailable; completed using deterministic static lexical & URI safety rules.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveToHistory = async () => {
    if (!user || !result) return;
    setSaving(true);
    setError(null);
    try {
      await addScamCheck(user.uid, {
        inputSnippet: inputText.trim().slice(0, 400),
        riskLevel: result.riskLevel,
        confidence: result.confidence,
        explanation: result.explanation,
        indicatorsSummary: result.indicators.map((i) => i.label).join(' · ') || 'No lexical red flags matched',
        analysisSource: result.analysisSource,
      });
      setSavedNotice('Saved safety check to your persistent inspection history.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save inspection record.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Static Inspection Safety Notice */}
      <Card>
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[#D5851F]" />
              <h2 className="text-lg font-bold text-[#3B281B]">
                Financial Scam & Phishing Safety Assistant
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-[#6B5342] max-w-3xl leading-relaxed">
              Paste suspicious SMS alerts, WhatsApp messages, UPI payment links, or invoice prompts to inspect for OTP harvesting, remote-access lures, fake urgency hooks, and deceptive domains.
            </p>
          </div>
          <div className="p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3] text-xs text-[#5A3E2B] flex items-center gap-2 shrink-0">
            <Lock className="w-4 h-4 text-[#6E8F53] shrink-0" />
            <span>Static inspection only — ClearBalance never opens or fetches URLs</span>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Input Workbench */}
        <Card className="lg:col-span-5 space-y-4">
          <form onSubmit={handleAnalyze} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#5A3E2B] mb-1.5">
                Message, Payment Prompt, or URL to Inspect
              </label>
              <textarea
                rows={6}
                maxLength={4000}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder="Paste SMS text, WhatsApp message, UPI collect link, or suspicious URL here..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F7F3EA] border border-[#CFC3AE] text-sm text-[#3B281B] focus:outline-none focus:border-[#5A3E2B]"
              />
              <p className="text-[11px] text-[#7D6857] mt-1 tabular-nums">
                {inputText.length}/4000 characters · Inspected lexically without network requests
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="walnut" size="sm" disabled={analyzing}>
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Inspecting Safely...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    Run Static Safety Check
                  </>
                )}
              </Button>
              {inputText && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setInputText('');
                    setResult(null);
                    setError(null);
                    setSavedNotice(null);
                    setFallbackNote(null);
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          </form>

          <div className="pt-3 border-t border-[#E6DEC9] space-y-2">
            <p className="text-xs font-semibold text-[#5A3E2B]">Test with Sample Scenarios</p>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PROMPTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setInputText(sample.text);
                    setError(null);
                    setSavedNotice(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[#EDE5D6] hover:bg-[#E2D6C2] text-[11px] font-medium text-[#3B281B] cursor-pointer transition-colors"
                >
                  {sample.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs text-[#7D2B1D]">
              {error}
            </div>
          )}
        </Card>

        {/* Inspection Output Panel */}
        <Card className="lg:col-span-7 space-y-4">
          {!result ? (
            <EmptyState
              icon={<ShieldCheck className="w-6 h-6 text-[#6E8F53]" />}
              title="Ready for static fraud inspection"
              description="Paste any suspicious bank SMS, refund prompt, or payment link on the left. ClearBalance evaluates linguistic and URL structure patterns without visiting external links."
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E6DEC9]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`px-3 py-1 rounded-lg border text-xs font-bold ${riskBadgeStyle(result.riskLevel)}`}
                  >
                    Risk Level: {result.riskLevel}
                  </span>
                  <span className="text-xs font-semibold text-[#5A3E2B] tabular-nums">
                    Confidence: {result.confidence}%
                  </span>
                  <span className="text-xs text-[#7D6857]">
                    · {result.analysisSource === 'ai' ? 'AI + Static Pattern Check' : 'Local Deterministic Fallback'}
                  </span>
                </div>

                {user && (
                  <Button variant="secondary" size="sm" onClick={handleSaveToHistory} disabled={saving}>
                    <BookmarkCheck className="w-3.5 h-3.5 text-[#5A7B41]" />
                    {saving ? 'Saving...' : 'Save to History'}
                  </Button>
                )}
              </div>

              {fallbackNote && (
                <div className="p-3 rounded-xl bg-[#F6E9D2]/80 border border-[#E0C38E] text-xs text-[#6B4512]">
                  {fallbackNote}
                </div>
              )}

              {savedNotice && (
                <div className="p-3 rounded-xl bg-[#E4EEDB] border border-[#9BB983] text-xs font-medium text-[#3F592B] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{savedNotice}</span>
                </div>
              )}

              <div>
                <h3 className="text-sm font-bold text-[#3B281B] mb-1">Assessment Summary</h3>
                <p className="text-sm text-[#4A3424] leading-relaxed">{result.explanation}</p>
              </div>

              <div>
                <h4 className="text-xs font-bold text-[#5A3E2B] mb-2">
                  Detected Indicators ({result.indicators.length})
                </h4>
                {result.indicators.length === 0 ? (
                  <p className="text-xs text-[#6B5342] p-3 rounded-xl bg-[#F3EDE0] border border-[#DFD5C3]">
                    No common OTP, remote-access, or deceptive domain syntax signals detected. Continue verifying via your official bank app.
                  </p>
                ) : (
                  <div className="divide-y divide-[#ECE3D3] border border-[#E1D7C5] rounded-xl bg-[#F7F3EA] px-3.5">
                    {result.indicators.map((ind, idx) => (
                      <div key={idx} className="py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#3B281B]">{ind.label}</span>
                          <span
                            className={`text-[11px] font-semibold uppercase ${
                              ind.severity === 'high'
                                ? 'text-[#B44634]'
                                : ind.severity === 'medium'
                                  ? 'text-[#B4532A]'
                                  : 'text-[#6B5342]'
                            }`}
                          >
                            {ind.severity}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B5342] mt-0.5 leading-relaxed">{ind.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-[#E8EFE1] border border-[#C3D5B1]">
                  <h4 className="text-xs font-bold text-[#3F592B] mb-2">Recommended Safeguards</h4>
                  <ul className="space-y-1.5 text-xs text-[#3B281B]">
                    {result.recommendedActions.map((act, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#5A7B41] shrink-0 mt-0.5" />
                        <span>{act}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F6E9D2]/75 border border-[#E0C38E]">
                  <h4 className="text-xs font-bold text-[#6B4512] mb-2">Important Limitations</h4>
                  <ul className="space-y-1.5 text-xs text-[#6B4512]">
                    {result.limitations.map((lim, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#D5851F] shrink-0 mt-0.5" />
                        <span>{lim}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Persistent Scam Check History */}
      <Card>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-bold text-[#3B281B]">
              Saved Safety Inspection History ({scamChecks.length})
            </h3>
            <p className="text-xs text-[#6B5342]">
              Previously inspected messages and links saved for your reference.
            </p>
          </div>
        </div>

        {scamChecks.length === 0 ? (
          <p className="text-xs text-[#6B5342] py-4">
            No saved checks yet. Run an inspection above and click "Save to History" to keep a record.
          </p>
        ) : (
          <div className="divide-y divide-[#ECE3D3]">
            {scamChecks.map((rec) => (
              <div
                key={rec.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold ${riskBadgeStyle(rec.riskLevel)}`}
                    >
                      {rec.riskLevel} Risk
                    </span>
                    <span className="text-xs text-[#6B5342] tabular-nums">
                      Confidence {rec.confidence}% · {rec.analysisSource === 'ai' ? 'AI + Static' : 'Local Static'}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#3B281B] truncate max-w-2xl">
                    "{rec.inputSnippet}"
                  </p>
                  <p className="text-[11px] text-[#6B5342]">
                    {rec.indicatorsSummary || rec.explanation}
                  </p>
                </div>

                {user && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => deleteScamCheck(user.uid, rec.id)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-[#8C5B4D]" />
                    Delete
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
