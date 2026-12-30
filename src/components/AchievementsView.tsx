import { Check, Flame, Lock, Sparkles } from 'lucide-react';
import {
  ACHIEVEMENTS,
  DAILY_REWARDS,
  getAchievementProgress,
  getMaxRebirthLevelForTime,
  getNextRebirthTier,
  getRebirthMultiplier,
  getScaledDailyReward,
  isMaxRebirthLevel,
  MAX_REBIRTH_LEVEL,
  PART1_MAX_REBIRTH_LEVEL,
  REBIRTH_TIERS,
} from '../game/economy';
import { formatMoney, formatWhole, getUtcDateKey } from '../game/format';
import type { AchievementDefinition, PlayerSaveData } from '../game/types';

interface AchievementsViewProps {
  save: PlayerSaveData;
  canClaimDaily: boolean;
  dailyRewardMultiplier?: number;
  dailyRewardsEnabled?: boolean;
  rebirthing?: boolean;
  part2Released?: boolean;
  onClaimDaily: () => void;
  onClaimAchievement: (achievement: AchievementDefinition) => void;
  onRequestRebirth: () => void;
}

export function AchievementsView({
  save,
  canClaimDaily,
  dailyRewardMultiplier = 1,
  dailyRewardsEnabled = true,
  rebirthing = false,
  part2Released = false,
  onClaimDaily,
  onClaimAchievement,
  onRequestRebirth,
}: AchievementsViewProps) {
  const todayKey = getUtcDateKey();
  const nextDaySlot = save.lastDailyClaimDate === todayKey
    ? (save.loginStreak - 1) % DAILY_REWARDS.length
    : save.loginStreak % DAILY_REWARDS.length;

  const maxRebirthLevel = getMaxRebirthLevelForTime(part2Released);
  const isMaxRebirth = isMaxRebirthLevel(save.rebirthCount, maxRebirthLevel);
  const isFinalMaxRebirth = isMaxRebirthLevel(save.rebirthCount, MAX_REBIRTH_LEVEL);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const nextTier = getNextRebirthTier(save.rebirthCount, maxRebirthLevel);
  const nextRebirthMult = nextTier ? nextTier.multiplier : rebirthMult;
  const capTierIndex = Math.max(0, Math.min(REBIRTH_TIERS.length - 1, maxRebirthLevel - 1));
  const rebirthThreshold = nextTier ? nextTier.requiredMoney : REBIRTH_TIERS[capTierIndex].requiredMoney;
  const missingMoney = Math.max(0, rebirthThreshold - save.balance);
  const canRebirth = !isMaxRebirth && Boolean(nextTier) && save.balance >= rebirthThreshold && !rebirthing;
  const rebirthPct = isMaxRebirth
    ? 100
    : Math.max(0, Math.min(100, (save.balance / rebirthThreshold) * 100));

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
          Progression &amp; Rewards
        </h1>
        <p className="mt-1 text-sm text-[#B8C4E8]">
          {save.claimedAchievementIds.length} of {ACHIEVEMENTS.length} achievements claimed · {save.loginStreak} day login streak · {isFinalMaxRebirth ? `MAX REBIRTH (${MAX_REBIRTH_LEVEL}/${MAX_REBIRTH_LEVEL})` : `${save.rebirthCount}/${maxRebirthLevel} rebirths`}
        </p>
      </div>

      {/* Daily Rewards + Rebirth row */}
      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.95fr]">
        {/* Daily Login Streak */}
        <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display flex items-center gap-2 text-xl font-bold text-white">
                <Flame className="h-5 w-5 text-amber-400" />
                Daily Login Rewards
              </h2>
              <p className="mt-0.5 text-xs text-[#B8C4E8]">
                Current streak: {save.loginStreak} {save.loginStreak === 1 ? 'day' : 'days'} · Resets daily at 00:00 UTC
              </p>
            </div>
            <button
              type="button"
              disabled={!canClaimDaily || !dailyRewardsEnabled}
              onClick={onClaimDaily}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                canClaimDaily && dailyRewardsEnabled
                  ? 'bg-amber-400 text-[#070B1E] hover:bg-amber-300'
                  : 'cursor-default border border-[#2D3B73] bg-[#141D46] text-[#9FB0DC]'
              }`}
            >
              {!dailyRewardsEnabled
                ? 'Paused'
                : canClaimDaily
                  ? `Claim ${formatMoney(getScaledDailyReward(nextDaySlot, save.rebirthCount, dailyRewardMultiplier))}`
                  : 'Claimed Today'}
            </button>
          </div>

          <div className="mt-5 grid grid-cols-4 gap-2 sm:grid-cols-7">
            {DAILY_REWARDS.map((reward, idx) => {
              const claimed =
                save.lastDailyClaimDate === todayKey
                  ? idx <= nextDaySlot
                  : idx < save.loginStreak % DAILY_REWARDS.length;
              const isTodayTarget = canClaimDaily && dailyRewardsEnabled && idx === nextDaySlot;
              const amount = getScaledDailyReward(idx, save.rebirthCount, dailyRewardMultiplier);

              return (
                <div
                  key={reward.day}
                  className={`flex flex-col items-center justify-center rounded-2xl p-3 text-center transition ${
                    claimed
                      ? 'bg-amber-400/15 text-amber-200 ring-1 ring-inset ring-amber-400/40'
                      : isTodayTarget
                        ? 'bg-purple-500/25 text-white ring-2 ring-inset ring-amber-400'
                        : 'bg-[#141D46]/80 text-[#9FB0DC]'
                  }`}
                >
                  <span className="text-[11px] font-medium">{reward.label}</span>
                  <span className="font-mono mt-1 text-xs font-bold tabular-nums text-white">
                    {formatMoney(amount)}
                  </span>
                  <span className="mt-1 text-[11px]">
                    {claimed ? (
                      <Check className="h-3.5 w-3.5 text-amber-300" />
                    ) : isTodayTarget ? (
                      <span className="font-semibold text-amber-300">Today</span>
                    ) : (
                      reward.bonusMultiplierNote || '—'
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Rebirth System */}
        <section className="flex flex-col justify-between rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display flex items-center gap-2 text-xl font-bold text-white">
                <Sparkles className="h-5 w-5 text-purple-300" />
                Rebirth System
              </h2>
              <span className="font-mono rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 py-0.5 text-xs font-bold tabular-nums text-violet-200">
                {isFinalMaxRebirth
                  ? 'MAX REBIRTH'
                  : isMaxRebirth
                    ? 'PART 2 COMING SOON'
                    : `Rebirth ${save.rebirthCount} / ${maxRebirthLevel}`}
              </span>
            </div>

            {isMaxRebirth ? (
              <div className="mt-4 rounded-2xl border border-amber-400/35 bg-[#121B42]/90 p-4 text-center">
                <p className="font-display text-lg font-extrabold tracking-wide text-amber-300">
                  {isFinalMaxRebirth ? 'MAX REBIRTH' : `REBIRTH ${PART1_MAX_REBIRTH_LEVEL} COMPLETE`}
                </p>
                <p className="font-mono mt-1 text-sm font-bold text-white">
                  x{rebirthMult} EVERYTHING
                </p>
                <p className="mt-1.5 text-xs text-[#B8C4E8]">
                  {isFinalMaxRebirth
                    ? 'More rebirths coming soon!'
                    : 'Rebirths 11–15 (up to x16 Everything) unlock Dec 31, 2026 at 00:00 Botswana Time!'}
                </p>
              </div>
            ) : (
              <p className="mt-1.5 text-xs leading-relaxed text-[#B8C4E8]">
                Reset balance and upgrade levels to permanently upgrade your Everything multiplier across clicks, money per second, and daily rewards while keeping every unlocked coin.
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-[#26336B] bg-[#0A102B] px-3 py-2">
                <p className="text-[11px] text-[#9FB0DC]">Current Multiplier</p>
                <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-white">
                  x{rebirthMult} {isMaxRebirth ? 'EVERYTHING' : ''}
                </p>
              </div>
              <div className="rounded-xl border border-[#26336B] bg-[#0A102B] px-3 py-2">
                <p className="text-[11px] text-[#9FB0DC]">
                  {isMaxRebirth ? 'Max Tier Reached' : 'Next Multiplier'}
                </p>
                <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-amber-300">
                  {isMaxRebirth ? `x${rebirthMult} MAX` : `x${nextRebirthMult} EVERYTHING`}
                </p>
              </div>
              <div className="rounded-xl border border-[#26336B] bg-[#0A102B] px-3 py-2">
                <p className="text-[11px] text-[#9FB0DC]">Your Money</p>
                <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-white">
                  {formatMoney(save.balance)}
                </p>
              </div>
              <div className="rounded-xl border border-[#26336B] bg-[#0A102B] px-3 py-2">
                <p className="text-[11px] text-[#9FB0DC]">
                  {isMaxRebirth ? 'Status' : `Rebirth ${nextTier?.level} Cost`}
                </p>
                <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-violet-200">
                  {isMaxRebirth ? 'MAX REBIRTH' : formatMoney(rebirthThreshold)}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-baseline justify-between gap-2 text-xs tabular-nums">
              <span className="font-semibold text-white">
                {isMaxRebirth
                  ? `Level ${maxRebirthLevel} of ${maxRebirthLevel} complete`
                  : `Progress to Rebirth #${nextTier?.level}`}
              </span>
              <span className="font-mono font-semibold text-amber-300">
                {rebirthPct.toFixed(0)}%
              </span>
            </div>
            <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-[#1C2858]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-purple-400 transition-all duration-300"
                style={{ width: `${rebirthPct}%` }}
              />
            </div>
            <p className="font-mono mt-1.5 text-[11px] tabular-nums text-[#B8C4E8]">
              {isFinalMaxRebirth
                ? `x${rebirthMult} EVERYTHING permanently active · More rebirths coming soon!`
                : isMaxRebirth
                  ? `x${rebirthMult} EVERYTHING active · Rebirths 11–15 unlock Dec 31, 2026`
                  : `${formatMoney(save.balance)} / ${formatMoney(rebirthThreshold)} current money required`}
            </p>
          </div>

          <button
            type="button"
            disabled={!canRebirth}
            onClick={onRequestRebirth}
            className={`mt-5 w-full rounded-xl px-4 py-2.5 text-sm font-bold transition ${
              canRebirth
                ? 'cursor-pointer bg-gradient-to-r from-amber-400 to-yellow-300 text-[#070B1E] hover:brightness-105'
                : 'cursor-not-allowed border border-[#2D3B73] bg-[#141D46] text-[#8E9DC8]'
            }`}
          >
            {isFinalMaxRebirth
              ? 'MAX REBIRTH'
              : isMaxRebirth
                ? 'Rebirths 11–15 Coming Dec 31, 2026'
                : rebirthing
                  ? 'Rebirthing…'
                  : canRebirth
                    ? `Rebirth #${nextTier?.level} for x${nextRebirthMult} Everything`
                    : `Need ${formatMoney(missingMoney)} more to Rebirth`}
          </button>
        </section>
      </div>

      {/* Rebirth Tiers Overview */}
      <section className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 shadow-lg">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-white">
            Rebirth Tiers (1–{MAX_REBIRTH_LEVEL})
          </h2>
          <p className="text-xs text-[#9FB0DC]">
            {part2Released
              ? 'Permanent non-stacking Everything multiplier up to x16'
              : 'Permanent Everything multiplier up to x11 now · Rebirths 11–15 (x12–x16) unlock Dec 31, 2026'}
          </p>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {REBIRTH_TIERS.map((tier) => {
            const lockedPart2 = !part2Released && tier.level > PART1_MAX_REBIRTH_LEVEL;
            const completed = save.rebirthCount >= tier.level;
            const isNext = !lockedPart2 && !isMaxRebirth && nextTier?.level === tier.level;
            return (
              <div
                key={tier.level}
                className={`rounded-2xl border px-3 py-2.5 text-center transition ${
                  lockedPart2
                    ? 'border-[#212D5C] bg-[#080D24]/70 text-[#7D8CB8] opacity-75'
                    : completed
                      ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200'
                      : isNext
                        ? 'border-amber-400/70 bg-amber-400/10 text-white ring-1 ring-amber-400/30'
                        : 'border-[#253264] bg-[#0A102B]/75 text-[#9FB0DC]'
                }`}
              >
                <div className="flex items-center justify-center gap-1 text-[11px] font-bold">
                  {lockedPart2 ? (
                    <Lock className="h-3 w-3 text-sky-400" />
                  ) : completed ? (
                    <Check className="h-3 w-3 text-emerald-300" />
                  ) : null}
                  <span>Rebirth {tier.level}</span>
                </div>
                <p className="font-mono mt-1 text-xs font-bold tabular-nums text-white">
                  {formatMoney(tier.requiredMoney)}
                </p>
                <p
                  className={`font-mono mt-0.5 text-[11px] font-bold tabular-nums ${
                    lockedPart2
                      ? 'text-sky-300/80'
                      : completed
                        ? 'text-emerald-300'
                        : isNext
                          ? 'text-amber-300'
                          : 'text-violet-300'
                  }`}
                >
                  {lockedPart2 ? `x${tier.multiplier} · Dec 31` : `x${tier.multiplier}`}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Achievements Grid */}
      <section>
        <h2 className="font-display text-2xl font-bold text-white">
          Milestones
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ACHIEVEMENTS.map((ach) => {
            const current = getAchievementProgress(ach, save);
            const pct = Math.min(100, (current / ach.targetValue) * 100);
            const unlocked = current >= ach.targetValue;
            const claimed = save.claimedAchievementIds.includes(ach.id);
            const isMoneyMetric =
              ach.requirementType === 'lifetimeEarnings' ||
              ach.requirementType === 'mpsBase';

            return (
              <div
                key={ach.id}
                className={`flex flex-col justify-between rounded-2xl border p-5 shadow-md ${
                  claimed
                    ? 'border-[#253264] bg-[#0A102B]/85'
                    : unlocked
                      ? 'border-amber-400/70 bg-[#121B42]/95 ring-1 ring-amber-400/25'
                      : 'border-[#2D3B73] bg-[#0D1433]/92'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-base font-bold text-white">
                      {ach.title}
                    </h3>
                    <span className="font-mono shrink-0 text-xs font-semibold tabular-nums text-amber-300">
                      +{formatMoney(ach.rewardCash)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-[#B8C4E8]">{ach.description}</p>

                  <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2858]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        claimed || unlocked ? 'bg-amber-400' : 'bg-sky-400/60'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="font-mono mt-1.5 text-[11px] tabular-nums text-[#B8C4E8]">
                    {isMoneyMetric
                      ? `${formatMoney(Math.min(current, ach.targetValue))} / ${formatMoney(ach.targetValue)}`
                      : `${formatWhole(Math.min(current, ach.targetValue))} / ${formatWhole(ach.targetValue)}`}
                  </p>
                </div>

                <div className="mt-4">
                  {claimed ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                      <Check className="h-3.5 w-3.5 text-emerald-300" />
                      Claimed
                    </span>
                  ) : unlocked ? (
                    <button
                      type="button"
                      onClick={() => onClaimAchievement(ach)}
                      className="w-full rounded-xl bg-amber-400 px-4 py-2 text-xs font-bold text-[#070B1E] transition hover:bg-amber-300"
                    >
                      Claim {formatMoney(ach.rewardCash)}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-[#8E9DC8]">
                      In progress
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
