import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  COINS,
  EVENT_COINS,
  getCoinById,
  getMaxRebirthLevelForTime,
  getRebirthMultiplier,
  isMaxRebirthLevel,
} from '../game/economy';
import { formatMoney, formatWhole } from '../game/format';
import {
  ALL_WHEEL_REWARDS,
  formatRemainingDuration,
  getActiveTempBoostMultiplier,
  getRemainingBoostMs,
  NEW_YEAR_WHEEL_REWARDS,
} from '../game/newYearEvent';
import { validatePasswordStrength, type UserAccountRecord } from '../lib/authService';
import { isValidUsernameFormat } from '../lib/cloudSync';
import { getFriendlyErrorMessage } from '../lib/firebase';
import type { PlayerEventProgress, PlayerSaveData } from '../game/types';
import { CoinVisual } from './CoinVisual';
import { VerifiedBadge } from './VerifiedBadge';

interface ProfileViewProps {
  save: PlayerSaveData;
  authUser: {
    uid: string;
    email: string | null;
    displayName: string | null;
    emailVerified: boolean;
    hasPasswordProvider: boolean;
  };
  accountRecord: UserAccountRecord | null;
  authLoading: boolean;
  syncStatus: 'idle' | 'saving' | 'saved' | 'error' | 'offline';
  syncMessage: string;
  lastSyncedAtMs: number | null;
  muted: boolean;
  eventProgress?: PlayerEventProgress | null;
  serverTimeOffsetMs?: number;
  part2Released?: boolean;
  onToggleMute: () => void;
  onSendVerificationEmail: () => Promise<void>;
  onRefreshVerification: () => Promise<boolean>;
  onSendPasswordReset: (email: string) => Promise<void>;
  onLinkPassword: (password: string, confirmPassword: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateUsername: (newName: string) => Promise<void>;
  onForceSync: () => Promise<void>;
}

export function ProfileView({
  save,
  authUser,
  accountRecord,
  authLoading,
  syncStatus,
  syncMessage,
  lastSyncedAtMs,
  muted,
  eventProgress = null,
  serverTimeOffsetMs = 0,
  part2Released = false,
  onToggleMute,
  onSendVerificationEmail,
  onRefreshVerification,
  onSendPasswordReset,
  onLinkPassword,
  onSignOut,
  onUpdateUsername,
  onForceSync,
}: ProfileViewProps) {
  const [usernameInput, setUsernameInput] = useState(save.username);
  const [usernameError, setUsernameError] = useState('');
  const [usernameSuccess, setUsernameSuccess] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [resetBusy, setResetBusy] = useState(false);

  // Signed-in email verification & password linking state
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [newPwd, setNewPwd] = useState('');
  const [confirmNewPwd, setConfirmNewPwd] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMessage, setPwdMessage] = useState('');
  const [pwdError, setPwdError] = useState('');

  useEffect(() => {
    setUsernameInput(save.username);
  }, [save.username]);

  const equippedCoin = getCoinById(save.equippedCoinId);
  const passwordLinked = Boolean(
    authUser.hasPasswordProvider || accountRecord?.passwordCredentialLinked
  );

  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);
  const activeBoostMult = getActiveTempBoostMultiplier(eventProgress, nowMs);
  const remainingBoostMs = getRemainingBoostMs(eventProgress, nowMs);

  useEffect(() => {
    if (activeBoostMult <= 1) return;
    const id = window.setInterval(() => setNowMs(Date.now() + serverTimeOffsetMs), 1000);
    return () => window.clearInterval(id);
  }, [activeBoostMult, serverTimeOffsetMs]);

  const maxRebirthLevel = getMaxRebirthLevelForTime(part2Released);
  const availableEventCoins = EVENT_COINS.filter(
    (c) =>
      !c.part2Only ||
      part2Released ||
      save.ownedCoinIds.includes(c.id) ||
      Boolean(eventProgress?.ownedEventCoinIds.includes(c.id))
  );
  const ownedEventCoins = EVENT_COINS.filter(
    (c) =>
      save.ownedCoinIds.includes(c.id) ||
      Boolean(eventProgress?.ownedEventCoinIds.includes(c.id))
  );
  const equippedEventCoin = equippedCoin.isEvent ? equippedCoin : null;
  const visibleWheelRewards = ALL_WHEEL_REWARDS.filter(
    (reward) =>
      part2Released ||
      NEW_YEAR_WHEEL_REWARDS.some((p1) => p1.id === reward.id) ||
      (eventProgress?.wheelRewardCounts?.[reward.id] ?? 0) > 0
  );

  const handleUsernameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setUsernameError('');
    setUsernameSuccess('');
    const trimmed = usernameInput.trim();
    if (!isValidUsernameFormat(trimmed)) {
      setUsernameError('Use 3–20 letters, numbers, or underscores.');
      return;
    }
    setSavingName(true);
    try {
      await onUpdateUsername(trimmed);
      setUsernameSuccess('Username updated across your profile and leaderboard.');
    } catch (err) {
      setUsernameError(getFriendlyErrorMessage(err, 'Could not update username.'));
    } finally {
      setSavingName(false);
    }
  };

  const handleSendVerifyEmail = async () => {
    setPwdError('');
    setPwdMessage('');
    setVerifyBusy(true);
    try {
      await onSendVerificationEmail();
      setPwdMessage(
        `Verification link sent to ${authUser.email || 'your email'}. Open the link, then click Refresh Status.`
      );
    } catch (err) {
      setPwdError(getFriendlyErrorMessage(err, 'Could not send verification email right now.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleRefreshVerifyStatus = async () => {
    setPwdError('');
    setPwdMessage('');
    setVerifyBusy(true);
    try {
      const verified = await onRefreshVerification();
      setPwdMessage(
        verified
          ? 'Your email verification status is now Verified.'
          : 'Email is still unverified. Check your inbox or spam folder for the verification link.'
      );
    } catch (err) {
      setPwdError(getFriendlyErrorMessage(err, 'Could not refresh verification status.'));
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    setPwdError('');
    setPwdMessage('');
    const targetEmail = (authUser.email || '').trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      setPwdError('No email address is attached to this account.');
      return;
    }
    setResetBusy(true);
    try {
      await onSendPasswordReset(targetEmail);
      setPwdMessage(`A password reset link has been sent to ${targetEmail}.`);
    } catch (err) {
      setPwdError(getFriendlyErrorMessage(err, 'Could not send password reset email.'));
    } finally {
      setResetBusy(false);
    }
  };

  const handleLinkPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdMessage('');
    const check = validatePasswordStrength(newPwd);
    if (!check.valid) {
      setPwdError(check.errors[0] || 'Password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmNewPwd) {
      setPwdError('Passwords do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      await onLinkPassword(newPwd, confirmNewPwd);
      setNewPwd('');
      setConfirmNewPwd('');
      setPwdMessage('Password credential linked securely to your account.');
    } catch (err) {
      setPwdError(getFriendlyErrorMessage(err, 'Unable to link password.'));
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
          Profile &amp; Cloud Save
        </h1>
        <p className="mt-1 text-sm text-[#B8C4E8]">
          Manage your registered account username, email verification, password security, New Year&apos;s Festival stats, and cloud save status.
        </p>
      </div>

      {/* Account Card */}
      <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg sm:p-7">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <CoinVisual coin={equippedCoin} size="md" />
              <div>
                <h2 className="font-display flex items-center gap-2 text-2xl font-bold text-white">
                  <span>{save.username}</span>
                  {save.isVerifiedOwner && <VerifiedBadge size="md" />}
                </h2>
                <p className="text-xs text-[#B8C4E8]">
                  {save.isVerifiedOwner ? 'Verified Owner · ' : ''}
                  {authUser.email || 'Signed-in account'} · Account ID {authUser.uid.slice(0, 8)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#2D3B73] bg-[#141D46] px-4 py-2 text-xs font-semibold text-white transition hover:border-amber-400/50 hover:bg-[#1A2658]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          {/* Username selection */}
          <form
            onSubmit={(e) => void handleUsernameSubmit(e)}
            className="border-t border-[#233063] pt-5"
          >
            <label
              htmlFor="username-input"
              className="block text-sm font-semibold text-white"
            >
              Public Leaderboard Username
            </label>
            <p className="mt-0.5 text-xs text-[#B8C4E8]">
              3–20 characters using letters, numbers, or underscores. Your email is never shared publicly.
            </p>
            <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
              <input
                id="username-input"
                type="text"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                disabled={authLoading || save.isVerifiedOwner}
                maxLength={20}
                className="flex-1 rounded-xl border border-[#2D3B73] bg-[#0A102B] px-4 py-2.5 text-sm font-medium text-white outline-none transition focus:border-amber-400 focus:ring-2 focus:ring-amber-400/20 disabled:cursor-not-allowed disabled:opacity-70"
                placeholder="Choose a username"
              />
              <button
                type="submit"
                disabled={
                  authLoading ||
                  savingName ||
                  save.isVerifiedOwner ||
                  usernameInput.trim() === save.username
                }
                className="whitespace-nowrap rounded-xl bg-amber-400 px-5 py-2.5 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-[#19234B] disabled:text-[#6D7FB5]"
              >
                {save.isVerifiedOwner ? 'Locked (Owner)' : savingName ? 'Saving...' : 'Save Username'}
              </button>
            </div>
            {usernameError && (
              <p className="mt-2 text-xs font-medium text-rose-300">{usernameError}</p>
            )}
            {usernameSuccess && (
              <p className="mt-2 text-xs font-medium text-emerald-300">{usernameSuccess}</p>
            )}
          </form>

          {/* Account Security & Password Management */}
          <div className="border-t border-[#233063] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {authUser.emailVerified ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-300" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-amber-300" />
                )}
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Account Security &amp; Credentials
                  </h3>
                  <p className="text-xs text-[#B8C4E8]">
                    {authUser.emailVerified ? 'Email verified' : 'Email unverified'} ·{' '}
                    {passwordLinked
                      ? 'Password linked (encrypted by Firebase Auth)'
                      : 'No password linked yet'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!authUser.emailVerified && authUser.email && (
                  <>
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={() => void handleSendVerifyEmail()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-950/35 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:border-amber-400 disabled:opacity-60"
                    >
                      <MailCheck className="h-3.5 w-3.5" />
                      {verifyBusy ? 'Sending...' : 'Send Verification Email'}
                    </button>
                    <button
                      type="button"
                      disabled={verifyBusy}
                      onClick={() => void handleRefreshVerifyStatus()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D3B73] bg-[#141D46] px-3 py-2 text-xs font-semibold text-[#CBD5F5] transition hover:text-white disabled:opacity-60"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh Status
                    </button>
                  </>
                )}
                {passwordLinked && authUser.email && (
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => void handleForgotPassword()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D3B73] bg-[#141D46] px-3.5 py-2 text-xs font-semibold text-white transition hover:border-amber-400/50 disabled:opacity-60"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                    {resetBusy ? 'Sending...' : 'Send Password Reset Email'}
                  </button>
                )}
              </div>
            </div>

            {!passwordLinked && (
              <form
                onSubmit={(e) => void handleLinkPasswordSubmit(e)}
                className="mt-3 rounded-2xl border border-[#233063] bg-[#0A102B] p-4"
              >
                <p className="text-xs font-semibold text-white">
                  Add a Password for Email Sign-In
                </p>
                <p className="mt-0.5 text-xs text-[#B8C4E8]">
                  Optional: set a password (minimum 8 characters; any mix of letters, numbers, or symbols) to sign in with your email as well as Google.
                </p>
                <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
                  <div className="relative">
                    <input
                      type={showNewPwd ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      disabled={pwdBusy}
                      placeholder="New password"
                      className="w-full rounded-xl border border-[#2D3B73] bg-[#0D1433] px-3.5 py-2 pr-9 text-xs font-medium text-white outline-none focus:border-amber-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPwd((v) => !v)}
                      aria-label={showNewPwd ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9FB0DC] hover:text-white"
                    >
                      {showNewPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  <input
                    type={showNewPwd ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmNewPwd}
                    onChange={(e) => setConfirmNewPwd(e.target.value)}
                    disabled={pwdBusy}
                    placeholder="Confirm password"
                    className="w-full rounded-xl border border-[#2D3B73] bg-[#0D1433] px-3.5 py-2 text-xs font-medium text-white outline-none focus:border-amber-400"
                  />
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={pwdBusy || !newPwd || !confirmNewPwd}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:opacity-60"
                  >
                    {pwdBusy ? 'Linking...' : 'Link Password'}
                  </button>
                </div>
              </form>
            )}

            {pwdError && <p className="mt-2 text-xs font-medium text-rose-300">{pwdError}</p>}
            {pwdMessage && <p className="mt-2 text-xs font-medium text-emerald-300">{pwdMessage}</p>}
          </div>

          {/* Cloud sync status */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#233063] pt-5">
            <div className="flex items-center gap-2.5 text-xs text-[#B8C4E8]">
              <Cloud className="h-4 w-4 text-amber-300" />
              <span>
                {syncStatus === 'saving'
                  ? 'Saving...'
                  : syncStatus === 'error'
                    ? 'Save failed — retrying...'
                    : syncStatus === 'offline'
                      ? 'Offline — changes waiting to sync'
                      : lastSyncedAtMs
                      ? `Saved at ${new Date(lastSyncedAtMs).toLocaleTimeString()}`
                      : 'Saved'}
              </span>
            </div>
            <button
              type="button"
              disabled={authLoading || syncStatus === 'saving'}
              onClick={() => void onForceSync()}
              className="rounded-xl border border-[#2D3B73] bg-[#141D46] px-4 py-2 text-xs font-semibold text-white transition hover:border-amber-400/50 disabled:opacity-60"
            >
              {syncStatus === 'saving' ? 'Saving...' : 'Sync Now'}
            </button>
          </div>
        </div>
      </section>

      {/* New Year's Fireworks Festival Statistics */}
      <section className="rounded-3xl border border-amber-400/35 bg-gradient-to-br from-[#121944]/95 via-[#181748]/95 to-[#0D1433]/95 p-6 shadow-xl sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>New Year&apos;s Fireworks Festival</span>
            </p>
            <h2 className="font-display mt-0.5 text-xl font-extrabold text-white">
              Festival Statistics &amp; Rewards
            </h2>
          </div>
          {activeBoostMult > 1 && remainingBoostMs > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-400/15 px-3 py-1.5 text-xs font-bold text-amber-200">
              <Zap className="h-3.5 w-3.5 text-amber-300" />
              <span>
                {activeBoostMult}× Boost · {formatRemainingDuration(remainingBoostMs)} left
              </span>
            </div>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: 'Fireworks Balance', value: formatWhole(eventProgress?.fireworksBalance ?? 0) },
            { label: 'Total FW Earned', value: formatWhole(eventProgress?.totalFireworksEarned ?? 0) },
            { label: 'Total FW Spent', value: formatWhole(eventProgress?.totalFireworksSpent ?? 0) },
            { label: 'Wheel Spins', value: formatWhole(eventProgress?.wheelSpinsCount ?? 0) },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[#2B3A75] bg-[#0A102B]/85 p-4"
            >
              <p className="text-[11px] font-medium text-[#9FB0DC]">{stat.label}</p>
              <p className="font-mono mt-1 text-lg font-extrabold tabular-nums text-amber-300">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-[#2B3A75] bg-[#0A102B]/85 p-4">
            <p className="text-xs font-semibold text-[#9FB0DC]">
              Event Coins Owned
            </p>
            <p className="font-mono mt-1 text-base font-bold text-white">
              {ownedEventCoins.length} / {availableEventCoins.length}
            </p>
            <p className="mt-1 text-xs text-[#B8C4E8]">
              Equipped Event Coin:{' '}
              <span className="font-semibold text-amber-200">
                {equippedEventCoin ? `${equippedEventCoin.name} (${equippedEventCoin.multiplier.toLocaleString()}×)` : 'None'}
              </span>
            </p>
          </div>
          <div className="rounded-2xl border border-[#2B3A75] bg-[#0A102B]/85 p-4">
            <p className="text-xs font-semibold text-[#9FB0DC]">
              Validated Event Clicks
            </p>
            <p className="font-mono mt-1 text-base font-bold text-white">
              {formatWhole(eventProgress?.validatedEventClicks ?? 0)}
            </p>
            <p className="mt-1 text-xs text-[#B8C4E8]">
              250-click milestones completed:{' '}
              <span className="font-mono font-semibold text-white">
                {formatWhole(eventProgress?.rewardedClickCycles ?? 0)}
              </span>
            </p>
          </div>
        </div>

        <div className="mt-4 border-t border-[#26356B] pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[#9FB0DC]">
            Wheel Rewards Received
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {visibleWheelRewards.map((reward) => {
              const count = eventProgress?.wheelRewardCounts?.[reward.id] ?? 0;
              return (
                <div
                  key={reward.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#233063] bg-[#0A102B]/70 px-3 py-2 text-xs"
                >
                  <span className="truncate text-[#CBD5F5]">{reward.shortLabel}</span>
                  <span className="font-mono shrink-0 font-bold tabular-nums text-amber-300">
                    {formatWhole(count)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Player Stats Grid */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {[
          { label: 'Current Balance', value: formatMoney(save.balance) },
          { label: 'Lifetime Earnings', value: formatMoney(save.lifetimeEarnings) },
          { label: 'Total Clicks', value: formatWhole(save.totalClicks) },
          { label: 'Coins Collected', value: `${save.ownedCoinIds.length} / ${COINS.length}` },
          {
            label: 'Rebirths',
            value: isMaxRebirthLevel(save.rebirthCount, maxRebirthLevel)
              ? `MAX (${maxRebirthLevel}/${maxRebirthLevel})`
              : `${save.rebirthCount} / ${maxRebirthLevel}`,
          },
          {
            label: 'Rebirth Boost',
            value: isMaxRebirthLevel(save.rebirthCount, maxRebirthLevel)
              ? `x${getRebirthMultiplier(save.rebirthCount)} MAX`
              : `x${getRebirthMultiplier(save.rebirthCount)}`,
          },
          { label: 'Login Streak', value: `${save.loginStreak} days` },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-[#2D3B73] bg-[#0D1433]/92 p-5 shadow-md"
          >
            <p className="text-xs font-medium text-[#9FB0DC]">{stat.label}</p>
            <p className="font-mono mt-1 text-xl font-bold tabular-nums text-white">
              {stat.value}
            </p>
          </div>
        ))}
      </section>

      {/* Preferences */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-md">
        <div className="flex items-center gap-3">
          {muted ? (
            <VolumeX className="h-5 w-5 text-[#9FB0DC]" />
          ) : (
            <Volume2 className="h-5 w-5 text-amber-300" />
          )}
          <div>
            <h3 className="font-display text-base font-bold text-white">
              Sound Effects
            </h3>
            <p className="text-xs text-[#B8C4E8]">
              Coin chimes, firework bursts, wheel ticks, and unlock sounds.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleMute}
          className="rounded-xl border border-[#2D3B73] bg-[#141D46] px-4 py-2 text-xs font-semibold text-white transition hover:border-amber-400/50"
        >
          {muted ? 'Unmute Audio' : 'Mute Audio'}
        </button>
      </section>
    </div>
  );
}
