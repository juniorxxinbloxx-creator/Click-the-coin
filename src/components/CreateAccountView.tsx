import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { validatePasswordStrength } from '../lib/authService';
import {
  isReservedOwnerUsername,
  isUsernameAvailable,
  isValidUsernameFormat,
  VERIFIED_OWNER_USERNAME,
} from '../lib/cloudSync';
import { getFriendlyErrorMessage } from '../lib/firebase';

interface CreateAccountViewProps {
  uid: string;
  email: string;
  emailVerified: boolean;
  hasPasswordProvider: boolean;
  isServerVerifiedOwner: boolean;
  onCreateAccount: (params: {
    username: string;
    password: string;
    confirmPassword: string;
  }) => Promise<void>;
  onSendVerificationEmail: () => Promise<void>;
  onRefreshVerification: () => Promise<boolean>;
  onCancelSignOut: () => Promise<void>;
}

export function CreateAccountView({
  uid,
  email,
  emailVerified,
  hasPasswordProvider,
  isServerVerifiedOwner,
  onCreateAccount,
  onSendVerificationEmail,
  onRefreshVerification,
  onCancelSignOut,
}: CreateAccountViewProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [checkingName, setCheckingName] = useState(false);
  const [nameAvailable, setNameAvailable] = useState<boolean | null>(null);
  const [nameCheckMessage, setNameCheckMessage] = useState('');

  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const trimmedUsername = username.trim();
  const formatOk = isValidUsernameFormat(trimmedUsername);
  const reservedBlocked =
    isReservedOwnerUsername(trimmedUsername) &&
    (!isServerVerifiedOwner || trimmedUsername !== VERIFIED_OWNER_USERNAME);

  const pwdValidation = useMemo(() => validatePasswordStrength(password), [password]);
  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const passwordSectionReady = hasPasswordProvider || (pwdValidation.valid && passwordsMatch);

  // Debounced live username availability check
  useEffect(() => {
    let active = true;
    setNameAvailable(null);
    setNameCheckMessage('');

    if (!trimmedUsername) {
      return;
    }
    if (!formatOk) {
      setNameAvailable(false);
      setNameCheckMessage('Use 3–20 characters: letters, numbers, or underscores.');
      return;
    }
    if (reservedBlocked) {
      setNameAvailable(false);
      setNameCheckMessage(
        'The username "junior_owner" is reserved exclusively for the verified site owner.'
      );
      return;
    }

    setCheckingName(true);
    const timer = window.setTimeout(async () => {
      try {
        const ok = await isUsernameAvailable(trimmedUsername, uid);
        if (!active) return;
        setNameAvailable(ok);
        setNameCheckMessage(
          ok ? 'Username is available.' : 'That username is already taken. Choose another.'
        );
      } catch {
        if (!active) return;
        setNameAvailable(null);
        setNameCheckMessage('Could not verify username availability right now.');
      } finally {
        if (active) setCheckingName(false);
      }
    }, 320);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [trimmedUsername, formatOk, reservedBlocked, uid]);

  const handleSendVerify = async () => {
    setErrorMsg('');
    setVerifyNotice('');
    setVerifyBusy(true);
    try {
      await onSendVerificationEmail();
      setVerifyNotice(
        `Verification email sent to ${email}. Open the link in your inbox, then click Refresh Status.`
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to send verification email right now.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerify = async () => {
    setErrorMsg('');
    setVerifyNotice('');
    setVerifyBusy(true);
    try {
      const verified = await onRefreshVerification();
      setVerifyNotice(
        verified
          ? 'Email verification confirmed.'
          : 'Email is still unverified. You can continue creating your player profile or verify anytime.'
      );
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to refresh verification status.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!formatOk) {
      setErrorMsg('Username must be 3–20 characters using letters, numbers, or underscores.');
      return;
    }
    if (reservedBlocked) {
      setErrorMsg('The username "junior_owner" is reserved for the verified owner.');
      return;
    }
    if (nameAvailable === false) {
      setErrorMsg(nameCheckMessage || 'Please choose an available username.');
      return;
    }
    if (!hasPasswordProvider) {
      if (!pwdValidation.valid) {
        setErrorMsg(pwdValidation.errors[0] || 'Password must be at least 8 characters long.');
        return;
      }
      if (!passwordsMatch) {
        setErrorMsg('Password and Confirm Password must match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      await onCreateAccount({
        username: trimmedUsername,
        password,
        confirmPassword,
      });
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, 'Unable to create your account. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-[#070B1E] px-4 py-8 text-[#F8FAFC] sm:px-6 sm:py-12">
      <div className="relative z-10 mx-auto max-w-lg">
        <div className="mb-6 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Click the Coin · New Player Setup
            </p>
            <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight text-white">
              Create Account
            </h1>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void onCancelSignOut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D3B73] bg-[#0D1433] px-3.5 py-2 text-xs font-semibold text-[#CBD5F5] transition hover:border-amber-400/60 hover:text-white disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" />
            Switch Account
          </button>
        </div>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-5 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-2xl sm:p-8"
        >
          <p className="text-sm leading-relaxed text-[#B8C4E8]">
            This email does not have a Click the Coin player profile yet. Choose your unique username{hasPasswordProvider ? '' : ' and password'} to finish creating your independent account.
          </p>

          {/* Email & Truthful Firebase Verification Status */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#9FB0DC]">
              Account Email Address
            </label>
            <div
              className={`mt-1.5 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                emailVerified
                  ? 'border-emerald-400/40 bg-emerald-950/40'
                  : 'border-amber-400/40 bg-amber-950/35'
              }`}
            >
              <span className="truncate text-sm font-semibold text-white">{email}</span>
              {emailVerified ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  Verified
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-amber-300">
                  <AlertCircle className="h-4 w-4" />
                  Unverified
                </span>
              )}
            </div>

            {!emailVerified && (
              <div className="mt-2 space-y-2 rounded-xl border border-[#233063] bg-[#0A102B] p-3 text-xs text-[#B8C4E8]">
                <p>
                  Firebase reports this email is currently unverified. You can still finish creating your player account now, or send a verification link to your inbox.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={verifyBusy || submitting}
                    onClick={() => void handleSendVerify()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D3B73] bg-[#141D46] px-3 py-1.5 text-xs font-semibold text-white transition hover:border-amber-400/60"
                  >
                    <MailCheck className="h-3.5 w-3.5 text-amber-300" />
                    {verifyBusy ? 'Sending...' : 'Send Verification Email'}
                  </button>
                  <button
                    type="button"
                    disabled={verifyBusy || submitting}
                    onClick={() => void handleRefreshVerify()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D3B73] bg-[#141D46] px-3 py-1.5 text-xs font-semibold text-[#CBD5F5] transition hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh Status
                  </button>
                </div>
                {verifyNotice && (
                  <p className="font-medium text-emerald-300">{verifyNotice}</p>
                )}
              </div>
            )}
          </div>

          {/* Username */}
          <div>
            <label
              htmlFor="signup-username"
              className="block text-sm font-semibold text-white"
            >
              Username
            </label>
            <p className="mt-0.5 text-xs text-[#9FB0DC]">
              3–20 characters (letters, numbers, underscores). Shown on the global leaderboard.
            </p>
            <div className="relative mt-2">
              <input
                id="signup-username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={submitting}
                maxLength={20}
                placeholder="Choose a unique username"
                className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-4 py-2.5 pr-10 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
              />
              {trimmedUsername && !checkingName && nameAvailable !== null && (
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
                  {nameAvailable ? (
                    <UserCheck className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <XCircle className="h-4 w-4 text-rose-400" />
                  )}
                </span>
              )}
            </div>
            {trimmedUsername && (
              <p
                className={`mt-1.5 text-xs font-medium ${
                  checkingName
                    ? 'text-[#9FB0DC]'
                    : nameAvailable
                      ? 'text-emerald-300'
                      : 'text-rose-300'
                }`}
              >
                {checkingName ? 'Checking availability...' : nameCheckMessage}
              </p>
            )}
          </div>

          {hasPasswordProvider ? (
            <div className="flex items-start gap-2 rounded-2xl border border-emerald-400/40 bg-emerald-950/40 p-3.5 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Your password credential is already secured in Firebase Authentication. Pick your username above and click Create Account to finish setup.
              </span>
            </div>
          ) : (
            <>
              {/* Password */}
              <div>
                <label
                  htmlFor="signup-password"
                  className="block text-sm font-semibold text-white"
                >
                  Password
                </label>
                <div className="relative mt-2">
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={submitting}
                    maxLength={128}
                    placeholder="At least 8 characters"
                    className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-4 py-2.5 pr-11 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9FB0DC] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                <p className="mt-1.5 text-xs text-[#9FB0DC]">
                  Any combination of lowercase letters, uppercase letters, numbers, and symbols is allowed.
                </p>

                <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                  {[
                    { ok: pwdValidation.checks.minLength, label: 'Minimum 8 characters' },
                    { ok: passwordsMatch, label: 'Passwords match' },
                  ].map((rule) => (
                    <div
                      key={rule.label}
                      className={`flex items-center gap-1.5 ${
                        rule.ok ? 'font-medium text-emerald-300' : 'text-[#9FB0DC]'
                      }`}
                    >
                      <CheckCircle2
                        className={`h-3.5 w-3.5 ${
                          rule.ok ? 'text-emerald-300' : 'text-[#4F619B]'
                        }`}
                      />
                      <span>{rule.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Confirm Password */}
              <div>
                <label
                  htmlFor="signup-confirm-password"
                  className="block text-sm font-semibold text-white"
                >
                  Confirm Password
                </label>
                <div className="relative mt-2">
                  <input
                    id="signup-confirm-password"
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={submitting}
                    maxLength={128}
                    placeholder="Re-enter your password"
                    className="w-full rounded-xl border border-[#2D3B73] bg-[#0A102B] px-4 py-2.5 pr-11 text-sm font-medium text-white placeholder-[#6A7BB0] outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#9FB0DC] hover:text-white"
                  >
                    {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {confirmPassword.length > 0 && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      passwordsMatch ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {passwordsMatch ? 'Passwords match.' : 'Passwords do not match.'}
                  </p>
                )}
              </div>
            </>
          )}

          <div className="flex items-start gap-2 rounded-2xl border border-[#233063] bg-[#0A102B] p-3.5 text-xs text-[#B8C4E8]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <span>
              Your password is hashed and managed directly by Firebase Authentication. Passwords are never stored in plain text or viewable after creation.
            </span>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/40 bg-rose-950/50 px-4 py-3 text-xs font-semibold text-rose-200"
            >
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={
              submitting ||
              checkingName ||
              !formatOk ||
              reservedBlocked ||
              nameAvailable === false ||
              !passwordSectionReady
            }
            className="w-full rounded-xl bg-amber-400 px-5 py-3.5 text-sm font-bold text-[#070B1E] shadow-xs transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-[#19234B] disabled:text-[#6D7FB5]"
          >
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
