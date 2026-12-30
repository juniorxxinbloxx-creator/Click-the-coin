import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { validatePasswordStrength } from '../lib/authService';
import { getFriendlyErrorMessage } from '../lib/firebase';

export type AuthGateMode = 'login' | 'signup';

interface AuthGateViewProps {
  mode: AuthGateMode;
  redirectNotice?: string | null;
  onModeChange: (nextMode: AuthGateMode) => void;
  onGoogleAuth: () => Promise<void>;
  onEmailPasswordSignIn: (email: string, password: string) => Promise<void>;
  onEmailPasswordSignUp: (
    email: string,
    password: string,
    confirmPassword: string
  ) => Promise<void>;
  onSendPasswordReset: (email: string) => Promise<void>;
}

export function AuthGateView({
  mode,
  redirectNotice,
  onModeChange,
  onGoogleAuth,
  onEmailPasswordSignIn,
  onEmailPasswordSignUp,
  onSendPasswordReset,
}: AuthGateViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  const [busy, setBusy] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [suggestLoginSwitch, setSuggestLoginSwitch] = useState(false);

  useEffect(() => {
    setErrorMsg('');
    setNoticeMsg('');
    setSuggestLoginSwitch(false);
    setPassword('');
    setConfirmPassword('');
  }, [mode]);

  const pwdCheck = useMemo(() => validatePasswordStrength(password), [password]);
  const pwdsMatch = password.length > 0 && password === confirmPassword;
  const trimmedEmail = email.trim();
  const emailFormatValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);

  const handleGoogleClick = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    setSuggestLoginSwitch(false);
    setBusy(true);
    try {
      await onGoogleAuth();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Google sign-in was canceled or failed.'));
    } finally {
      setBusy(false);
    }
  };

  const handleFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');
    setSuggestLoginSwitch(false);

    if (!emailFormatValid) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setErrorMsg('Please enter your password.');
      return;
    }

    if (mode === 'signup') {
      if (!pwdCheck.valid) {
        setErrorMsg(pwdCheck.errors[0] || 'Password must be at least 8 characters long.');
        return;
      }
      if (!pwdsMatch) {
        setErrorMsg('Password and Confirm Password must match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'signup') {
        await onEmailPasswordSignUp(trimmedEmail, password, confirmPassword);
        setPassword('');
        setConfirmPassword('');
      } else {
        await onEmailPasswordSignIn(trimmedEmail, password);
        setPassword('');
      }
    } catch (err) {
      const msg = getFriendlyErrorMessage(
        err,
        mode === 'signup'
          ? 'Unable to create your account right now.'
          : 'Invalid email or password.'
      );
      if (mode === 'signup' && /already exists/i.test(msg)) {
        setSuggestLoginSwitch(true);
      }
      setErrorMsg(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    if (!emailFormatValid) {
      setErrorMsg('Enter your registered email address above to receive a password reset link.');
      return;
    }
    setResetBusy(true);
    try {
      await onSendPasswordReset(trimmedEmail);
      setNoticeMsg(
        `If an account exists for ${trimmedEmail.toLowerCase()}, a password reset link has been sent.`
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Could not send password reset email.'));
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#070B1E] px-4 py-8 text-[#F8FAFC] sm:px-6 sm:py-12">
      <div className="relative z-10 mx-auto max-w-md">
        {/* Clean Brand Header */}
        <div className="mb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-400/50 bg-amber-400/15 text-amber-300 shadow-lg shadow-amber-500/15">
            <Coins className="h-6 w-6" />
          </div>
          <p className="mt-3 text-xs font-bold uppercase tracking-wider text-amber-300">
            Click the Coin · New Year&apos;s Festival
          </p>
          <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight text-white">
            {mode === 'signup' ? 'Create Account' : 'Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-[#B8C4E8]">
            {mode === 'signup'
              ? 'Registered accounts only. Create an account to save coins, progress, and leaderboard rank.'
              : 'Sign in with your registered account to continue your saved progress.'}
          </p>
        </div>

        {/* Route / Security Notice */}
        {redirectNotice && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-400/40 bg-amber-950/40 px-4 py-3 text-xs font-medium text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>{redirectNotice}</span>
          </div>
        )}

        <div className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-2xl backdrop-blur-sm sm:p-7">
          {/* Segmented Switch: Create Account | Log In */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 rounded-xl border border-[#233063] bg-[#0A102B] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              disabled={busy}
              onClick={() => onModeChange('signup')}
              className={`rounded-lg py-2 text-xs font-bold transition sm:text-sm ${
                mode === 'signup'
                  ? 'bg-[#192556] text-white shadow-xs'
                  : 'text-[#9FB0DC] hover:text-white'
              }`}
            >
              Create Account
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              disabled={busy}
              onClick={() => onModeChange('login')}
              className={`rounded-lg py-2 text-xs font-bold transition sm:text-sm ${
                mode === 'login'
                  ? 'bg-[#192556] text-white shadow-xs'
                  : 'text-[#9FB0DC] hover:text-white'
              }`}
            >
              Log In
            </button>
          </div>

          {/* Primary Google Sign-In / Sign-Up Action */}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogleClick()}
            className="mt-5 flex w-full items-center justify-center gap-2.5 rounded-xl border border-[#3B4C91] bg-white px-5 py-3 text-sm font-bold text-[#070B1E] transition hover:bg-[#EDF2FF] disabled:opacity-60"
          >
            {busy ? 'Connecting...' : 'Continue with Google'}
          </button>
          <p className="mt-2 text-center text-xs text-[#9FB0DC]">
            {mode === 'signup'
              ? 'New Google emails are guided to choose a username & password. Existing emails log straight in.'
              : 'Automatically loads your existing account or guides new emails to registration.'}
          </p>

          <div className="my-5 flex items-center">
            <div className="flex-grow border-t border-[#233063]" />
            <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-[#8E9DC8]">
              Or with email &amp; password
            </span>
            <div className="flex-grow border-t border-[#233063]" />
          </div>

          {/* Email & Password Form */}
          <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="auth-gate-email"
                className="block text-xs font-semibold text-white"
              >
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9DC8]" />
                <input
                  id="auth-gate-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                  placeholder="you@gmail.com"
                  className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] py-2.5 pl-9 pr-3 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-gate-password"
                className="block text-xs font-semibold text-white"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9DC8]" />
                <input
                  id="auth-gate-password"
                  type={showPwd ? 'text' : 'password'}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                  className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] py-2.5 pl-9 pr-10 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  aria-label={showPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9FB0DC] hover:text-white"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {mode === 'signup' && (
                <p className="mt-1.5 text-xs text-[#9FB0DC]">
                  Minimum 8 characters; any letters, numbers, or symbols are allowed.
                </p>
              )}
            </div>

            {mode === 'signup' && (
              <div>
                <label
                  htmlFor="auth-gate-confirm-password"
                  className="block text-xs font-semibold text-white"
                >
                  Confirm Password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9DC8]" />
                  <input
                    id="auth-gate-confirm-password"
                    type={showPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={busy}
                    placeholder="Re-enter your password"
                    className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] py-2.5 pl-9 pr-3 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                  />
                </div>

                <div className="mt-2.5 flex flex-wrap gap-4 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      pwdCheck.checks.minLength ? 'font-medium text-emerald-300' : 'text-[#9FB0DC]'
                    }`}
                  >
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        pwdCheck.checks.minLength ? 'text-emerald-300' : 'text-[#4F619B]'
                      }`}
                    />
                    Minimum 8 characters
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 ${
                      pwdsMatch ? 'font-medium text-emerald-300' : 'text-[#9FB0DC]'
                    }`}
                  >
                    <CheckCircle2
                      className={`h-3.5 w-3.5 ${
                        pwdsMatch ? 'text-emerald-300' : 'text-[#4F619B]'
                      }`}
                    />
                    Passwords match
                  </span>
                </div>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="space-y-2 rounded-xl border border-rose-400/40 bg-rose-950/50 px-4 py-3 text-xs font-semibold text-rose-200"
              >
                <p>{errorMsg}</p>
                {suggestLoginSwitch && (
                  <button
                    type="button"
                    onClick={() => onModeChange('login')}
                    className="text-xs font-bold text-amber-300 underline"
                  >
                    Switch to Log In
                  </button>
                )}
              </div>
            )}

            {noticeMsg && (
              <p className="rounded-xl border border-emerald-400/40 bg-emerald-950/45 px-4 py-2.5 text-xs font-semibold text-emerald-200">
                {noticeMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={
                busy ||
                (mode === 'signup' && (!emailFormatValid || !pwdCheck.valid || !pwdsMatch))
              }
              className="w-full rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-[#070B1E] shadow-xs transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-[#19234B] disabled:text-[#6D7FB5]"
            >
              {busy
                ? mode === 'signup'
                  ? 'Creating Account...'
                  : 'Signing In...'
                : mode === 'signup'
                  ? 'Continue to Username Setup'
                  : 'Log In'}
            </button>

            {mode === 'login' && (
              <div className="flex items-center justify-between pt-1 text-xs">
                <button
                  type="button"
                  disabled={resetBusy || busy}
                  onClick={() => void handleForgotPassword()}
                  className="font-semibold text-amber-300 hover:underline disabled:opacity-60"
                >
                  {resetBusy ? 'Sending reset link...' : 'Forgot Password?'}
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('signup')}
                  className="font-semibold text-[#B8C4E8] hover:text-white"
                >
                  Need an account?
                </button>
              </div>
            )}
          </form>

          <div className="mt-5 flex items-start gap-2 border-t border-[#233063] pt-4 text-xs text-[#9FB0DC]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
            <span>
              Authenticated player accounts protect your balance, leaderboard standing, and purchases across every device.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
