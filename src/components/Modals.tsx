import { X } from 'lucide-react';
import { formatDuration, formatMoney } from '../game/format';

interface OfflineEarningsModalProps {
  earned: number;
  awayMs: number;
  mpsRate: number;
  onClaim: () => void;
}

export function OfflineEarningsModal({
  earned,
  awayMs,
  mpsRate,
  onClaim,
}: OfflineEarningsModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="offline-title"
    >
      <div className="animate-modal-rise w-full max-w-sm rounded-3xl border border-[#344482] bg-[#0D1433] p-7 text-center shadow-2xl">
        <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
          Offline earnings ready
        </p>
        <h2
          id="offline-title"
          className="font-display mt-1 text-2xl font-bold text-white"
        >
          Welcome back
        </h2>
        <p className="mt-2 text-sm text-[#B8C4E8]">
          While you were away for <span className="font-semibold text-white">{formatDuration(awayMs)}</span>, your passive upgrades earned:
        </p>
        <div className="my-5 rounded-2xl border border-amber-400/30 bg-[#0A102B] py-5">
          <div className="font-mono text-3xl font-bold tabular-nums text-amber-300">
            +{formatMoney(earned)}
          </div>
          <div className="mt-1 text-xs text-[#9FB0DC] tabular-nums">
            {formatMoney(mpsRate)}/sec passive rate (capped at 8h)
          </div>
        </div>
        <button
          type="button"
          onClick={onClaim}
          className="w-full rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-[#070B1E] shadow-sm transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
        >
          Claim Earnings
        </button>
      </div>
    </div>
  );
}

interface RebirthConfirmModalProps {
  currentRebirths: number;
  currentMult: number;
  nextMult: number;
  requiredMoney: number;
  currentBalance: number;
  submitting?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function RebirthConfirmModal({
  currentRebirths,
  currentMult,
  nextMult,
  requiredMoney,
  currentBalance,
  submitting = false,
  error = null,
  onConfirm,
  onCancel,
}: RebirthConfirmModalProps) {
  const missingMoney = Math.max(0, requiredMoney - currentBalance);
  const canAfford = currentBalance >= requiredMoney;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rebirth-title"
    >
      <div className="animate-modal-rise w-full max-w-md rounded-3xl border border-[#344482] bg-[#0D1433] p-7 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Rebirth #{currentRebirths + 1} · x{nextMult} Everything
            </p>
            <h2
              id="rebirth-title"
              className="font-display mt-1 text-2xl font-bold text-white"
            >
              Ascend for a permanent boost
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            aria-label="Close rebirth confirmation"
            className="rounded-lg p-1.5 text-[#B8C4E8] transition hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl border border-[#26336B] bg-[#0A102B] p-3.5 text-xs">
          <div>
            <p className="text-[#9FB0DC]">Required Money</p>
            <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-amber-300">
              {formatMoney(requiredMoney)}
            </p>
          </div>
          <div>
            <p className="text-[#9FB0DC]">Your Balance</p>
            <p className={`font-mono mt-0.5 text-sm font-bold tabular-nums ${canAfford ? 'text-emerald-300' : 'text-rose-300'}`}>
              {formatMoney(currentBalance)}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-2xl border border-emerald-400/25 bg-[#0A102B] p-4">
            <p className="font-semibold text-emerald-300">You keep</p>
            <ul className="mt-2 space-y-1 text-xs text-[#CBD5F5]">
              <li>All unlocked coins</li>
              <li>Achievements &amp; streak</li>
              <li>Lifetime leaderboard score</li>
              <li>Permanent x{nextMult} Everything boost</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-[#2D3B73] bg-[#0A102B] p-4">
            <p className="font-semibold text-amber-300">Resets to zero</p>
            <ul className="mt-2 space-y-1 text-xs text-[#CBD5F5]">
              <li>Current cash balance</li>
              <li>Upgrade levels</li>
              <li>Current run earnings</li>
              <li>Replaces x{currentMult} boost</li>
            </ul>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs font-medium text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-6 flex items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="flex-1 rounded-xl border border-[#2D3B73] bg-transparent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting || !canAfford}
            onClick={onConfirm}
            className="flex-1 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-[#1C2858] disabled:text-[#8E9DC8]"
          >
            {submitting
              ? 'Rebirthing…'
              : canAfford
                ? 'Confirm Rebirth'
                : `Need ${formatMoney(missingMoney)}`}
          </button>
        </div>
      </div>
    </div>
  );
}
