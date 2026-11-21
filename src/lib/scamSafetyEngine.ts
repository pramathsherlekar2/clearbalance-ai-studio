export type ScamRiskLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export interface ScamIndicator {
  label: string;
  severity: 'low' | 'medium' | 'high';
  detail: string;
}

export interface ScamAnalysisResult {
  riskLevel: ScamRiskLevel;
  confidence: number;
  indicators: ScamIndicator[];
  explanation: string;
  recommendedActions: string[];
  limitations: string[];
  analysisSource: 'ai' | 'local';
}

const OFFICIAL_DOMAINS = [
  'sbi.co.in',
  'onlinesbi.sbi',
  'hdfcbank.com',
  'icicibank.com',
  'axisbank.com',
  'kotak.com',
  'npci.org.in',
  'rbi.org.in',
  'incometax.gov.in',
  'uidai.gov.in',
  'chase.com',
  'bankofamerica.com',
  'wellsfargo.com',
  'paypal.com',
  'stripe.com',
  'amazon.in',
  'amazon.com',
];

const SHORTENER_HOSTS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'rb.gy',
  'is.gd',
  'cutt.ly',
  'ow.ly',
  'tiny.cc',
  'shorturl.at',
]);

/**
 * Strictly static local scam & phishing analyzer.
 * NEVER fetches, opens, or resolves external URLs over the network.
 */
export function analyzeScamLocally(rawInput: string): ScamAnalysisResult {
  const text = rawInput.trim();
  const lower = text.toLowerCase();
  const indicators: ScamIndicator[] = [];
  let score = 0;

  // 1. Sensitive credential / PIN / OTP harvesting signals
  if (/\b(otp|one\s*time\s*password|cvv|pin|mpin|upi\s*pin|atm\s*pin|netbanking\s*password|passcode|seed\s*phrase|recovery\s*phrase)\b/i.test(lower)) {
    score += 38;
    indicators.push({
      label: 'Credential or OTP Request',
      severity: 'high',
      detail: 'Legitimate banks, UPI apps, and regulators never ask you to share OTPs, PINs, CVVs, or passwords.',
    });
  }

  // 2. Remote-access / screen-sharing app lure
  if (/\b(anydesk|teamviewer|quicksupport|rustdesk|ultraviewer|airdroid|screen\s*share)\b/i.test(lower)) {
    score += 45;
    indicators.push({
      label: 'Remote Screen-Access Lure',
      severity: 'high',
      detail: 'Scammers frequently trick victims into installing remote-control apps to steal OTPs and banking sessions.',
    });
  }

  // 3. UPI Collect / "Receive Money by Entering PIN" trap
  const hasUpiUri = /upi:\/\/(?:pay|collect)/i.test(lower);
  const hasUpiHandle = /[a-z0-9._-]+@(okicici|okhdfcbank|okaxis|oksbi|ybl|ibl|axl|paytm|upi)\b/i.test(lower);
  if (hasUpiUri && /(receive|refund|cashback|prize|lottery|credit|collect)/i.test(lower)) {
    score += 42;
    indicators.push({
      label: 'UPI Collect / Refund Deception',
      severity: 'high',
      detail: 'A UPI pay link or PIN prompt ALWAYS debits your account — you never enter a UPI PIN to receive money.',
    });
  } else if (hasUpiUri || hasUpiHandle) {
    score += 14;
    indicators.push({
      label: 'Payment Handle / UPI URI Detected',
      severity: 'medium',
      detail: 'Verify the exact payee legal name inside your UPI app before authorizing any amount.',
    });
  }

  // 4. Urgency, account freeze, KYC expiry, or legal/customs threat hooks
  if (/\b(kyc\s*(expired|pending|update|suspend|block)|account\s*(will\s*be\s*)?(blocked|suspended|frozen|closed)|pan\s*update|electricity\s*(will\s*be\s*)?disconnect|customs\s*seized|digital\s*arrest|arrest\s*warrant|cbi|ncb|police\s*case)\b/i.test(lower)) {
    score += 34;
    indicators.push({
      label: 'Urgency / Intimidation Hook',
      severity: 'high',
      detail: 'Uses fear of account suspension, utility disconnection, KYC freeze, or fake legal action to rush compliance.',
    });
  } else if (/\b(urgent|immediately|within\s*\d+\s*(min|minute|hour)|last\s*warning|act\s*now|expires?\s*today)\b/i.test(lower)) {
    score += 18;
    indicators.push({
      label: 'Artificial Time Pressure',
      severity: 'medium',
      detail: 'Urgent countdown phrasing is a common social-engineering tactic to bypass careful verification.',
    });
  }

  // 5. Too-good-to-be-true lures (lottery, work-from-home task, high guaranteed return)
  if (/\b(won\s*a?\s*lottery|prize\s*money|guaranteed\s*return|double\s*your\s*money|part\s*time\s*job\s*telegram|prepaid\s*task|crypto\s*airdrop\s*claim)\b/i.test(lower)) {
    score += 32;
    indicators.push({
      label: 'Unrealistic Reward or Task Scam Signal',
      severity: 'high',
      detail: 'Promises windfall prizes, guaranteed high returns, or prepaid review-task payouts.',
    });
  }

  // 6. Static URL inspection (lexical only — ZERO network fetch)
  const urls = text.match(/https?:\/\/[^\s<>"')]+|www\.[^\s<>"')]+/gi) ?? [];
  for (const rawUrl of urls.slice(0, 5)) {
    const normalized = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();

      if (parsed.username || rawUrl.includes('@')) {
        score += 35;
        indicators.push({
          label: 'Deceptive "@" URL Structure',
          severity: 'high',
          detail: `URL "${rawUrl.slice(0, 60)}" contains "@" credential syntax to disguise the real destination host (${host}).`,
        });
      }

      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
        score += 35;
        indicators.push({
          label: 'Raw IP Address Link',
          severity: 'high',
          detail: `Link points directly to raw IP ${host} instead of an official institutional domain.`,
        });
      }

      if (SHORTENER_HOSTS.has(host)) {
        score += 24;
        indicators.push({
          label: 'Shortened / Obfuscated Link',
          severity: 'medium',
          detail: `Uses URL shortener (${host}) that hides the true destination domain.`,
        });
      }

      if (parsed.protocol === 'http:') {
        score += 16;
        indicators.push({
          label: 'Unencrypted HTTP Link',
          severity: 'medium',
          detail: `Link uses plain http:// (${host}) without TLS encryption.`,
        });
      }

      if (/\.(xyz|top|click|gq|tk|ml|cf|work|loan|live|icu)$/i.test(host)) {
        score += 24;
        indicators.push({
          label: 'High-Risk / Disposable TLD',
          severity: 'high',
          detail: `Domain "${host}" uses a TLD frequently abused in phishing campaigns.`,
        });
      }

      if (host.startsWith('xn--')) {
        score += 30;
        indicators.push({
          label: 'Punycode / Lookalike Domain',
          severity: 'high',
          detail: `Domain "${host}" uses internationalized Punycode encoding which can mimic legitimate brand names.`,
        });
      }

      // Check bank brand keyword inside non-official host
      const mentionsBankWord = /(hdfc|icici|sbi|axis|kotak|npci|rbi|paypal|chase|amazon|fedex|dhl|bluedart|indiapost)/i.test(host);
      const isOfficial = OFFICIAL_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
      if (mentionsBankWord && !isOfficial) {
        score += 36;
        indicators.push({
          label: 'Suspected Brand Impersonation Domain',
          severity: 'high',
          detail: `Host "${host}" embeds a known institution keyword on an unofficial domain.`,
        });
      }
    } catch {
      score += 12;
      indicators.push({
        label: 'Malformed URL Syntax',
        severity: 'low',
        detail: `Could not cleanly parse URL "${rawUrl.slice(0, 60)}".`,
      });
    }
  }

  let riskLevel: ScamRiskLevel = 'Low';
  if (score >= 70) riskLevel = 'Critical';
  else if (score >= 42) riskLevel = 'High';
  else if (score >= 18) riskLevel = 'Medium';

  const confidence = Math.min(96, Math.max(58, 62 + Math.min(34, indicators.length * 9)));

  const explanation =
    indicators.length === 0
      ? 'No common lexical phishing, OTP-harvesting, remote-access, or suspicious URL patterns matched in this text. However, clean static syntax does not guarantee the sender is genuine.'
      : `Static pattern inspection flagged ${indicators.length} risk signal(s), led by ${indicators[0].label.toLowerCase()}. Treat unsolicited financial requests cautiously.`;

  const recommendedActions =
    riskLevel === 'Low'
      ? [
          'Even at Low lexical risk, independently verify the sender inside your official bank or service app rather than relying on message text.',
          'Never share OTPs, UPI PINs, CVVs, or card numbers over SMS, WhatsApp, or phone calls.',
        ]
      : [
          'Do NOT tap any links, install screen-sharing apps, or authorize UPI collect requests from this message.',
          'Open your bank’s official app or dial the helpline printed on the back of your card to check your account status.',
          'Block and report the sender number/handle to your bank fraud desk or cybercrime portal (e.g., 1930 in India / bank fraud hotline).',
        ];

  return {
    riskLevel,
    confidence,
    indicators,
    explanation,
    recommendedActions,
    limitations: [
      'Strictly static inspection: ClearBalance never fetches or opens user-pasted URLs, so newly registered domains or live webpage redirects are not inspected.',
      'A Low risk result only means no known lexical scam patterns matched — it does NOT guarantee legitimacy.',
    ],
    analysisSource: 'local',
  };
}
