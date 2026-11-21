import { useState } from 'react';
import { ShieldCheck, Sparkles, ArrowRight } from 'lucide-react';
import { useFinance } from '../../context/FinanceContext';
import { Logo } from '../ui/Logo';
import { Button } from '../ui/Primitives';

function extractAuthErrorCode(err: unknown): string | null {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if (err instanceof Error) {
    const match = err.message.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

function formatFirebaseAuthError(err: unknown): string {
  const code = extractAuthErrorCode(err);
  const currentHost = typeof window !== 'undefined' && window.location.host ? window.location.host : 'this hostname';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Sign-in is not authorized for ${currentHost}. Add "${currentHost}" in Firebase Console → Authentication → Settings → Authorized domains, then retry.`;
    case 'auth/popup-blocked':
      return 'The Google sign-in popup was blocked by your browser or preview frame. Allow popups for this site and click Continue with Google again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'The Google sign-in popup was closed before sign-in finished. Click Continue with Google to try again.';
    case 'auth/network-request-failed':
      return 'Network connection to Google Authentication failed. Check your connection or temporarily disable strict content/ad blockers and retry.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is currently disabled for this project. Enable the Google provider in Firebase Authentication settings.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact your workspace administrator.';
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists using a different sign-in provider.';
    default:
      return 'Google sign-in could not be completed. Please try again.';
  }
}

export function LoadingScreen() {
  return (
    <div className="min-h-screen bg-[#F7F3EA] flex flex-col items-center justify-center p-6">
      <Logo variant="loading" />
      <p className="mt-5 text-sm font-medium text-[#5A3E2B] tracking-wide">
        Preparing your Living Money Model...
      </p>
    </div>
  );
}

export function AuthScreen() {
  const { signInWithGoogle, connectionError } = useFinance();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAuth = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F3EA] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-4">
        <div className="mb-2 text-center">
          <Logo variant="auth" />
          <p className="mt-3 text-sm font-serif italic text-[#6B5342]">
            Understand Your Money. Grow Your Future.
          </p>
        </div>

        <div className="bg-[#F3ECE0] border border-[#DDD3C0] rounded-2xl p-6 sm:p-8 shadow-sm">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#E7DEC9] rounded-xl mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#5A3E2B] text-[#FAF6EC] shadow-sm'
                  : 'text-[#5A3E2B] hover:bg-[#DDD3C0]/60'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`py-2 text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#5A3E2B] text-[#FAF6EC] shadow-sm'
                  : 'text-[#5A3E2B] hover:bg-[#DDD3C0]/60'
              }`}
            >
              Create Account
            </button>
          </div>

          <h1 className="text-xl font-bold text-[#3B281B]">
            {mode === 'login' ? 'Welcome back to ClearBalance' : 'Start your Living Money Model'}
          </h1>
          <p className="text-sm text-[#6B5342] mt-1.5 leading-relaxed">
            {mode === 'login'
              ? 'Sign in with your Google account to access your private financial twin, statements, and personalized guidance.'
              : 'Create your private ClearBalance workspace in seconds with verified Google authentication.'}
          </p>

          {(error || connectionError) && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-xl bg-[#F9E4DF] border border-[#D99B8C] text-xs text-[#7D2B1D] leading-relaxed"
            >
              {error || connectionError}
            </div>
          )}

          <div className="mt-6 space-y-3">
            <Button
              type="button"
              variant="walnut"
              size="lg"
              onClick={handleAuth}
              disabled={busy}
              className="w-full justify-center py-3 text-sm"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#FAF6EC"
                  d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                />
              </svg>
              {busy
                ? 'Connecting...'
                : mode === 'login'
                  ? 'Continue with Google'
                  : 'Create Account with Google'}
              <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </div>

          <div className="mt-6 pt-5 border-t border-[#DFD5C3] space-y-2.5 text-xs text-[#6B5342]">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[#6E8F53] shrink-0" />
              <span>Private owner-isolated Cloud Firestore financial storage</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-[#D5851F] shrink-0" />
              <span>Personal Finance Coach with Living Financial Twin & Anomaly Guardrails</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
