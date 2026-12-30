import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Gift,
  History,
  Lock,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { soundEngine } from '../game/audio';
import { getCoinById } from '../game/economy';
import { formatMoney } from '../game/format';
import {
  formatCountdownParts,
  formatRemainingDuration,
  getActiveTempBoostMultiplier,
  getActiveWheelRewards,
  getPart2CountdownMs,
  getRemainingBoostMs,
  isNewYearEventLive,
  isNewYearPart2Released,
  NEW_YEAR_PART2_WHEEL_REWARDS,
  NEW_YEAR_WHEEL_COST,
  NEW_YEAR_WHEEL_REWARDS,
} from '../game/newYearEvent';
import type {
  EventTransactionRecord,
  NewYearEventConfig,
  PlayerEventProgress,
  WheelRewardDefinition,
} from '../game/types';
import { loadMyRecentWheelHistory, type WheelSpinResponse } from '../lib/eventService';

interface NewYearWheelPanelProps {
  mode: 'modal' | 'inline';
  open?: boolean;
  onClose?: () => void;
  userId: string;
  balance: number;
  eventConfig: NewYearEventConfig;
  eventProgress: PlayerEventProgress | null;
  serverTimeOffsetMs: number;
  onSpinRequest: () => Promise<WheelSpinResponse>;
  onEquipCoin?: (coinId: string) => void | Promise<{ ok: boolean; reason?: string }>;
  equippingCoinId?: string | null;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function buildSlicePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

function isRareWheelReward(reward: WheelRewardDefinition): boolean {
  return (
    reward.kind === 'coin' ||
    reward.id === 'boost_x4_10m' ||
    reward.id === 'boost_x10_10m' ||
    reward.id === 'fireworks_10000'
  );
}

export const NewYearWheelPanel: React.FC<NewYearWheelPanelProps> = ({
  mode,
  open = true,
  onClose,
  userId,
  balance,
  eventConfig,
  eventProgress,
  serverTimeOffsetMs,
  onSpinRequest,
  onEquipCoin,
  equippingCoinId = null,
}) => {
  const [rotationDeg, setRotationDeg] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [spinError, setSpinError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    reward: WheelRewardDefinition;
    alreadyOwned: boolean;
  } | null>(null);
  const [history, setHistory] = useState<EventTransactionRecord[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);
  const spinTimerRef = useRef<number | null>(null);
  const tickTimerRef = useRef<number | null>(null);

  const isVisible = mode === 'inline' || open;
  const isLive = isNewYearEventLive(eventConfig, nowMs);
  const part2Released = isNewYearPart2Released(nowMs);
  const activeRewards = useMemo(() => getActiveWheelRewards(nowMs), [part2Released]);
  const sliceCount = activeRewards.length;
  const sliceAngle = 360 / sliceCount;

  const part2RemainingMs = getPart2CountdownMs(nowMs);
  const part2Countdown = formatCountdownParts(part2RemainingMs);

  const canAfford = balance >= NEW_YEAR_WHEEL_COST;
  const activeBoostMult = getActiveTempBoostMultiplier(eventProgress, nowMs);
  const remainingBoostMs = getRemainingBoostMs(eventProgress, nowMs);

  useEffect(() => {
    if (!isVisible) return;
    setNowMs(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => setNowMs(Date.now() + serverTimeOffsetMs), 1000);
    return () => window.clearInterval(id);
  }, [isVisible, serverTimeOffsetMs]);

  useEffect(() => {
    if (!isVisible || !userId) return;
    let cancelled = false;
    void loadMyRecentWheelHistory(userId).then((rows) => {
      if (!cancelled) setHistory(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [isVisible, userId, eventProgress?.wheelSpinsCount]);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
      if (tickTimerRef.current) window.clearInterval(tickTimerRef.current);
    };
  }, []);

  const slices = useMemo(
    () =>
      activeRewards.map((reward, index) => {
        const start = index * sliceAngle;
        const end = start + sliceAngle;
        const mid = start + sliceAngle / 2;
        const labelPos = polarToCartesian(160, 160, 102, mid);
        return {
          reward,
          index,
          path: buildSlicePath(160, 160, 148, start, end),
          labelPos,
          mid,
        };
      }),
    [activeRewards, sliceAngle]
  );

  if (!isVisible) return null;

  const handleSpin = async () => {
    if (spinning || !isLive || !canAfford) return;
    setSpinError(null);
    setLastResult(null);
    setSpinning(true);

    const response = await onSpinRequest();
    if (!response.ok || !response.reward || typeof response.rewardIndex !== 'number') {
      soundEngine.playError();
      setSpinError(response.reason || 'Spin could not be completed. No money was deducted.');
      setSpinning(false);
      return;
    }

    const winner = response.reward;
    const rewardSliceCount =
      response.part2Released === true
        ? NEW_YEAR_PART2_WHEEL_REWARDS.length
        : response.part2Released === false
          ? NEW_YEAR_WHEEL_REWARDS.length
          : sliceCount;
    const rewardSliceAngle = 360 / rewardSliceCount;
    const targetSliceCenter = response.rewardIndex * rewardSliceAngle + rewardSliceAngle / 2;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const desiredMod = (360 - targetSliceCenter) % 360;
    const currentMod = ((rotationDeg % 360) + 360) % 360;
    const deltaToTarget = (desiredMod - currentMod + 360) % 360;
    const extraTurns = reducedMotion ? 0 : 6 * 360;
    const nextAngle = rotationDeg + extraTurns + deltaToTarget;

    setRotationDeg(nextAngle);

    if (reducedMotion) {
      setSpinning(false);
      setLastResult({ reward: winner, alreadyOwned: Boolean(response.alreadyOwned) });
      const isRare = isRareWheelReward(winner);
      if (isRare) soundEngine.playFireworkBurst();
      soundEngine.playWheelWin(isRare);
      return;
    }

    let ticks = 0;
    tickTimerRef.current = window.setInterval(() => {
      ticks += 1;
      soundEngine.playWheelTick();
      if (ticks >= 16 && tickTimerRef.current) {
        window.clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
    }, 240);

    spinTimerRef.current = window.setTimeout(() => {
      if (tickTimerRef.current) {
        window.clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
      setSpinning(false);
      setLastResult({ reward: winner, alreadyOwned: Boolean(response.alreadyOwned) });
      const isRare = isRareWheelReward(winner);
      if (isRare) soundEngine.playFireworkBurst();
      soundEngine.playWheelWin(isRare);
    }, 4300);
  };

  const wonCoinDef =
    lastResult?.reward.kind === 'coin' && lastResult.reward.coinId
      ? getCoinById(lastResult.reward.coinId)
      : null;

  const isRareWin = Boolean(lastResult && isRareWheelReward(lastResult.reward));

  const content = (
    <div
      className={
        mode === 'modal'
          ? 'animate-modal-rise relative max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-[#3B4B8C] bg-[#0D1433] p-4 text-[#F8FAFC] shadow-[0_24px_64px_rgba(0,0,0,0.7)] sm:p-6'
          : 'rounded-3xl border border-[#2D3B73] bg-[#0D1433]/95 p-4 text-[#F8FAFC] shadow-[0_14px_40px_rgba(2,6,23,0.45)] sm:p-6'
      }
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider uppercase ${
              part2Released
                ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
            }`}
          >
            <Gift className="h-3 w-3" />
            {part2Released ? "Part 2 Live · Updated Prize Wheel" : 'Server-Authoritative Prize Wheel'}
          </span>
          <h3 className="font-display mt-1.5 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
            {part2Released ? "New Year's Part 2 Wheel" : "New Year's Wheel"}
          </h3>
          <p className="mt-0.5 text-xs text-[#B8C4E8] sm:text-sm">
            Spin for <strong className="text-amber-300">$1,000,000,000</strong> normal money per try. Odds are fixed and verified server-side.
          </p>
        </div>

        {mode === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close wheel"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#3B4B8C] bg-[#161F47] text-[#CBD5F5] transition hover:bg-[#1E2A5C] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Balance & Active Boost Strip */}
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#34437E] bg-[#080D24]/80 px-3 py-2 text-xs">
          <span className="text-[#A8B4DC]">Your Balance:</span>
          <span className={`font-mono font-bold tabular-nums ${canAfford ? 'text-emerald-300' : 'text-rose-300'}`}>
            {formatMoney(balance)}
          </span>
        </div>
        <div className="inline-flex items-center gap-2 rounded-xl border border-[#34437E] bg-[#080D24]/80 px-3 py-2 text-xs">
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span className="text-[#A8B4DC]">Fireworks:</span>
          <span className="font-mono font-bold text-amber-300 tabular-nums">
            {(eventProgress?.fireworksBalance ?? 0).toLocaleString()}
          </span>
        </div>
        {activeBoostMult > 1 && (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3 py-2 text-xs font-bold text-amber-200 tabular-nums">
            <Zap className="h-3.5 w-3.5 text-amber-300" />
            {activeBoostMult}× Money Boost · {formatRemainingDuration(remainingBoostMs)}
          </div>
        )}
      </div>

      {!isLive && (
        <div className="mt-4 flex items-center gap-2 rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-100">
          <Lock className="h-4 w-4 shrink-0 text-rose-300" />
          The New Year&apos;s Fireworks Festival has ended. Wheel spins are currently disabled.
        </div>
      )}

      {/* Main Split: Wheel + Probabilities Table */}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[340px_1fr] lg:items-start">
        {/* SVG Wheel */}
        <div className="flex flex-col items-center">
          <div className="relative flex items-center justify-center">
            {/* Pointer Triangle */}
            <div
              className="pointer-events-none absolute -top-2.5 left-1/2 z-20 -translate-x-1/2 drop-shadow-[0_4px_10px_rgba(251,191,36,0.65)]"
              aria-hidden="true"
            >
              <svg width="28" height="28" viewBox="0 0 28 28">
                <polygon points="14,26 2,4 26,4" fill="#FBBF24" stroke="#0B1026" strokeWidth="2.5" />
              </svg>
            </div>

            <div className="relative h-[288px] w-[288px] sm:h-[320px] sm:w-[320px]">
              <svg
                viewBox="0 0 320 320"
                className="h-full w-full drop-shadow-[0_14px_30px_rgba(0,0,0,0.55)]"
                style={{
                  transform: `rotate(${rotationDeg}deg)`,
                  transition: spinning
                    ? 'transform 4.2s cubic-bezier(0.14, 0.85, 0.16, 1)'
                    : 'none',
                }}
                role="img"
                aria-label={
                  part2Released
                    ? "New Year's Part 2 Prize Wheel with 7 upgraded reward slices"
                    : "New Year's Prize Wheel with 7 reward slices"
                }
              >
                {/* Outer golden bezel */}
                <circle cx="160" cy="160" r="156" fill="#0B1026" stroke="#FBBF24" strokeWidth="5" />
                {slices.map((s) => (
                  <g key={s.reward.id}>
                    <path
                      d={s.path}
                      fill={s.reward.color}
                      stroke="#FDE68A"
                      strokeOpacity="0.45"
                      strokeWidth="1.5"
                    />
                    <text
                      x={s.labelPos.x}
                      y={s.labelPos.y}
                      fill={s.reward.textColor}
                      fontSize="10.5"
                      fontWeight="800"
                      textAnchor="middle"
                      dominantBaseline="middle"
                      transform={`rotate(${s.mid} ${s.labelPos.x} ${s.labelPos.y})`}
                    >
                      {s.reward.shortLabel}
                    </text>
                  </g>
                ))}
                {/* Center hub */}
                <circle cx="160" cy="160" r="24" fill="#0B1026" stroke="#FBBF24" strokeWidth="3.5" />
                <text
                  x="160"
                  y="161"
                  fill="#FDE68A"
                  fontSize="10"
                  fontWeight="800"
                  textAnchor="middle"
                  dominantBaseline="middle"
                >
                  {part2Released ? 'PT 2' : '2027'}
                </text>
              </svg>
            </div>
          </div>

          <button
            type="button"
            disabled={spinning || !isLive || !canAfford}
            onClick={() => void handleSpin()}
            className={`mt-5 inline-flex w-full max-w-[300px] items-center justify-center gap-2 whitespace-nowrap rounded-2xl px-6 py-3.5 text-sm font-extrabold tracking-tight transition ${
              spinning
                ? 'cursor-wait bg-violet-600/60 text-white'
                : !isLive
                  ? 'cursor-not-allowed bg-[#1E294F] text-[#7F8DB8]'
                  : !canAfford
                    ? 'cursor-not-allowed border border-rose-500/40 bg-rose-950/50 text-rose-200'
                    : 'cursor-pointer bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-[#0B1026] shadow-[0_8px_24px_rgba(245,158,11,0.4)] hover:brightness-110 active:scale-[0.98]'
            }`}
          >
            <Gift className="h-4 w-4" />
            {spinning
              ? 'Spinning…'
              : !isLive
                ? 'Event Closed'
                : !canAfford
                  ? 'Need $1B to Spin'
                  : 'Spin Wheel · $1B'}
          </button>

          {!canAfford && isLive && (
            <p className="mt-2 text-center text-[11px] text-rose-300">
              You need {formatMoney(NEW_YEAR_WHEEL_COST - balance)} more to spin.
            </p>
          )}

          {spinError && (
            <div className="mt-3 w-full rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-center text-xs text-rose-100">
              {spinError}
            </div>
          )}

          {lastResult && (
            <div
              className={`mt-3 w-full rounded-2xl border p-3.5 text-center ${
                isRareWin
                  ? 'animate-rare-win border-amber-300 bg-gradient-to-r from-amber-500/30 via-violet-500/30 to-sky-500/30'
                  : 'border-amber-400/60 bg-gradient-to-r from-amber-500/20 via-violet-500/20 to-sky-500/20'
              }`}
            >
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-amber-300 uppercase">
                {isRareWin ? (
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {isRareWin ? 'Rare Jackpot Won!' : 'You Won!'}
              </div>
              <p className="font-display mt-1 text-lg font-extrabold text-white">
                {lastResult.reward.label}
              </p>
              {lastResult.alreadyOwned && (
                <p className="mt-0.5 text-[11px] text-amber-200/90">
                  You already own this coin, so your collection stays intact.
                </p>
              )}
              {wonCoinDef && onEquipCoin && (
                <button
                  type="button"
                  disabled={Boolean(equippingCoinId)}
                  onClick={() => void onEquipCoin(wonCoinDef.id)}
                  className={`mt-2.5 inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold text-[#0B1026] transition ${
                    equippingCoinId === wonCoinDef.id
                      ? 'cursor-wait bg-amber-300/75'
                      : equippingCoinId
                        ? 'cursor-not-allowed bg-amber-400/50 opacity-60'
                        : 'cursor-pointer bg-amber-400 hover:bg-amber-300'
                  }`}
                >
                  {equippingCoinId === wonCoinDef.id
                    ? 'Equipping…'
                    : `Equip ${wonCoinDef.name}`}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Exact Rewards & Probabilities + Part 2 Locked Preview + Recent History */}
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#2D3B73] bg-[#080D24]/70 p-3.5">
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <h4 className="font-display text-sm font-bold text-white">
                {part2Released ? 'Part 2 Rewards & Odds' : 'Exact Rewards & Odds'}
              </h4>
              <span className="font-mono text-[11px] font-semibold text-amber-300 tabular-nums">
                Total: 100.0%
              </span>
            </div>
            <div className="divide-y divide-[#1E2A5C]">
              {activeRewards.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="truncate font-semibold text-[#F1F5F9]">
                      {r.label}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono font-bold text-amber-300 tabular-nums">
                    {r.probabilityPercent}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          {!part2Released && (
            <div className="rounded-2xl border border-sky-400/35 bg-[#0A1130]/90 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-200 uppercase">
                  <Lock className="h-3.5 w-3.5 text-sky-300" />
                  Part 2 Wheel · Coming Soon
                </span>
                <span className="font-mono text-[11px] font-bold text-amber-300 tabular-nums">
                  {part2Countdown.days}d {part2Countdown.hours.toString().padStart(2, '0')}h{' '}
                  {part2Countdown.minutes.toString().padStart(2, '0')}m{' '}
                  {part2Countdown.seconds.toString().padStart(2, '0')}s
                </span>
              </div>
              <p className="mb-2 text-[11px] text-[#B8C4E8]">
                Unlocks Dec 31, 2026 at 00:00 Botswana Time with upgraded jackpots:
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                {NEW_YEAR_PART2_WHEEL_REWARDS.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-1.5 rounded-lg border border-[#1E2A5C] bg-[#070B1E]/75 px-2.5 py-1.5 text-[#CBD5F5]"
                  >
                    <span className="truncate">{r.shortLabel}</span>
                    <span className="font-mono shrink-0 font-bold text-sky-300 tabular-nums">
                      {r.probabilityPercent}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Spin Rules Notice */}
          <div className="rounded-2xl border border-[#2D3B73]/70 bg-[#131B42]/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#B8C4E8]">
            <Clock className="mr-1.5 inline h-3.5 w-3.5 text-sky-300" />
            2×, 4×, 5×, and 10× boosts last 10 minutes from the server timestamp and never multiply together (no stacking). Winning coins unlocks them permanently.
          </div>

          {/* Recent Spin History */}
          <div className="rounded-2xl border border-[#2D3B73] bg-[#080D24]/70 p-3.5">
            <div className="flex items-center gap-2 pb-2">
              <History className="h-3.5 w-3.5 text-violet-300" />
              <h4 className="font-display text-sm font-bold text-white">
                Recent Spins ({eventProgress?.wheelSpinsCount ?? 0} total)
              </h4>
            </div>
            {history.length === 0 ? (
              <p className="py-2 text-xs text-[#8D9CC7]">
                No wheel spins recorded yet.
              </p>
            ) : (
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#1E2A5C] bg-[#0F1638]/80 px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="truncate font-semibold text-[#E2E8F0]">
                      {item.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#93A4D1] tabular-nums">
                      {new Date(item.serverTimeMs).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  if (mode === 'inline') {
    return content;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/80 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={part2Released ? "New Year's Part 2 Wheel" : "New Year's Wheel"}
      onClick={(e) => {
        if (e.target === e.currentTarget && !spinning && onClose) onClose();
      }}
    >
      {content}
    </div>
  );
};

