import React, { useEffect, useState } from 'react';
import { Clock, Gift, Lock, ShoppingBag, Sparkles, Timer } from 'lucide-react';
import {
  formatCountdownParts,
  getClickCycleProgress,
  getPart2CountdownMs,
  isNewYearEventLive,
  isNewYearPart2Released,
} from '../game/newYearEvent';
import type { NewYearEventConfig, PlayerEventProgress } from '../game/types';

interface NewYearBannerProps {
  eventConfig: NewYearEventConfig;
  eventProgress: PlayerEventProgress | null;
  pendingLocalClicks: number;
  serverTimeOffsetMs: number;
  onOpenWheel: () => void;
  onOpenEventShop: () => void;
}

export const NewYearBanner: React.FC<NewYearBannerProps> = ({
  eventConfig,
  eventProgress,
  pendingLocalClicks,
  serverTimeOffsetMs,
  onOpenWheel,
  onOpenEventShop,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);

  useEffect(() => {
    setNowMs(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setNowMs(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const isLive = isNewYearEventLive(eventConfig, nowMs);
  const part2Released = isNewYearPart2Released(nowMs);
  const remainingMs = Math.max(0, eventConfig.deadlineMs - nowMs);
  const countdown = formatCountdownParts(remainingMs);
  const part2RemainingMs = getPart2CountdownMs(nowMs);
  const part2Countdown = formatCountdownParts(part2RemainingMs);

  const validatedClicks = eventProgress?.validatedEventClicks ?? 0;
  const displayTotalClicks = validatedClicks + (isLive ? pendingLocalClicks : 0);
  const cycle = getClickCycleProgress(displayTotalClicks);
  const fireworksBalance = eventProgress?.fireworksBalance ?? 0;

  return (
    <div className="space-y-4">
      <section
        aria-label="New Year's Fireworks Festival"
        className="relative overflow-hidden rounded-3xl border border-[#3B4B8C]/70 bg-[#0D1433] shadow-[0_14px_40px_rgba(2,6,23,0.55)]"
      >
        {/* Background generated fireworks banner art */}
        <img
          src="./src/assets/images/new_year_banner_bg_1798537106534.jpg"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-55"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(100deg, rgba(8, 12, 31, 0.94) 0%, rgba(15, 21, 53, 0.84) 55%, rgba(46, 16, 101, 0.72) 100%)',
          }}
        />

        <div className="relative z-10 flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Title, Subtitle, Countdown */}
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-amber-300 uppercase">
                <Sparkles className="h-3 w-3" />
                {isLive ? 'Limited-Time Festival' : 'Festival Ended'}
              </span>
              {isLive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sky-200 tabular-nums">
                  <Clock className="h-3 w-3 text-sky-300" />
                  {countdown.days}d {countdown.hours.toString().padStart(2, '0')}h{' '}
                  {countdown.minutes.toString().padStart(2, '0')}m{' '}
                  {countdown.seconds.toString().padStart(2, '0')}s left
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-200">
                  <Timer className="h-3 w-3" />
                  Event Closed · Owned Coins Preserved
                </span>
              )}
            </div>

            <div>
              <h2 className="font-display text-lg font-extrabold tracking-tight text-amber-200 sm:text-xl lg:text-2xl">
                NEW YEAR&apos;S FIREWORKS FESTIVAL
              </h2>
              <p className="mt-0.5 text-xs text-[#CBD5F5] sm:text-sm">
                {isLive
                  ? 'Celebrate the New Year. Collect Fireworks. Win Exclusive Coins!'
                  : 'The festival has concluded. Your owned event coins remain permanently equipped and usable.'}
              </p>
            </div>
          </div>

          {/* Center: Fireworks balance & 250-click progress */}
          <div className="w-full rounded-2xl border border-[#3B4B8C]/70 bg-[#080D24]/75 p-3 backdrop-blur-sm lg:w-72 lg:shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-amber-200/90 uppercase">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Fireworks
              </span>
              <span className="font-mono text-base font-extrabold text-amber-300 tabular-nums">
                {fireworksBalance.toLocaleString()}
              </span>
            </div>

            <div className="mt-2">
              <div className="flex items-center justify-between text-[11px] text-[#B8C4E8] tabular-nums">
                <span>{cycle.currentInCycle} / 250 clicks</span>
                <span className="font-semibold text-violet-300">+500 Fireworks</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#1C2654]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(0, Math.min(100, cycle.percent))}%`,
                    background: 'linear-gradient(90deg, #60A5FA 0%, #A78BFA 50%, #FBBF24 100%)',
                  }}
                />
              </div>
              {pendingLocalClicks > 0 && isLive && (
                <p className="mt-1 text-[10px] text-sky-300/90">
                  Syncing {pendingLocalClicks} recent {pendingLocalClicks === 1 ? 'click' : 'clicks'}…
                </p>
              )}
            </div>
          </div>

          {/* Right: Quick Action Buttons */}
          <div className="flex shrink-0 flex-wrap gap-2 lg:flex-col">
            <button
              type="button"
              onClick={onOpenWheel}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-400 px-4 py-2.5 text-xs font-extrabold text-[#0B1026] shadow-[0_6px_18px_rgba(245,158,11,0.35)] transition hover:brightness-110 active:scale-[0.98] sm:text-sm"
            >
              <Gift className="h-4 w-4 shrink-0" />
              {part2Released ? 'Open Part 2 Wheel' : 'Open Wheel'}
            </button>
            <button
              type="button"
              onClick={onOpenEventShop}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-violet-400/50 bg-violet-600/25 px-4 py-2.5 text-xs font-bold text-violet-100 transition hover:bg-violet-600/40 active:scale-[0.98] sm:text-sm"
            >
              <ShoppingBag className="h-4 w-4 shrink-0" />
              Fireworks Shop
            </button>
          </div>
        </div>
      </section>

      {/* New Year's Part 2 Release Countdown / Live Banner */}
      <section
        aria-label="New Year's Part 2 Countdown"
        className={`relative overflow-hidden rounded-3xl border shadow-[0_14px_40px_rgba(2,6,23,0.55)] ${
          part2Released
            ? 'border-amber-400/70 bg-[#0D1433] ring-1 ring-amber-400/35'
            : 'border-sky-400/45 bg-[#0A102B]'
        }`}
      >
        <img
          src="./src/assets/images/new_year_part2_banner_1798568663042.jpg"
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-45"
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background: part2Released
              ? 'linear-gradient(100deg, rgba(10, 15, 42, 0.92) 0%, rgba(30, 27, 75, 0.85) 55%, rgba(120, 53, 15, 0.72) 100%)'
              : 'linear-gradient(100deg, rgba(6, 10, 28, 0.95) 0%, rgba(15, 23, 62, 0.88) 55%, rgba(49, 46, 129, 0.78) 100%)',
          }}
        />

        <div className="relative z-10 flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              {part2Released ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/70 bg-amber-400/20 px-2.5 py-1 text-[11px] font-extrabold tracking-wider text-amber-200 uppercase">
                  <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  NEW UPDATE AVAILABLE!
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/45 bg-sky-500/20 px-2.5 py-1 text-[11px] font-extrabold tracking-wider text-sky-200 uppercase">
                  <Lock className="h-3 w-3 text-sky-300" />
                  Coming Soon
                </span>
              )}
              <span className="text-[11px] font-semibold text-[#B8C4E8]">
                {part2Released
                  ? 'Live Globally · Part 2 Wheel, 2027 Coins & Rebirths 11–15 Unlocked'
                  : 'Automatic unlock at 00:00 Botswana Time (Africa/Gaborone, UTC+2)'}
              </span>
            </div>

            <h3 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-xl">
              {part2Released ? "NEW YEAR'S PART 2 IS HERE!" : "NEW YEAR'S PART 2"}
            </h3>
            <p className="text-xs font-bold tracking-wide text-amber-300 uppercase sm:text-sm">
              {part2Released
                ? 'Spin the Part 2 Wheel for 2027 Coin (5,000×), +$100B, x10 Boost & Rebirths up to Level 15 (x16)!'
                : 'COMING DECEMBER 31, 2026'}
            </p>
            {!part2Released && (
              <p className="text-[11px] text-[#CBD5F5]">
                Unlocks automatically: Part 2 Wheel (+$100B, x5/x10 Boosts, +10,000 Fireworks), 2027 Coin (5,000×), 2027 Movies Coin (2,750×), and Rebirths 11–15 (up to x16 Everything).
              </p>
            )}
          </div>

          {part2Released ? (
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenWheel}
                className="inline-flex cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-500 px-5 py-2.5 text-xs font-extrabold text-[#0B1026] shadow-[0_8px_22px_rgba(250,204,21,0.35)] transition hover:brightness-110 active:scale-[0.98] sm:text-sm"
              >
                <Sparkles className="h-4 w-4" />
                Spin Part 2 Wheel
              </button>
            </div>
          ) : (
            <div
              className="grid shrink-0 grid-cols-4 gap-2"
              aria-label="Countdown to New Year's Part 2 release"
            >
              {[
                { label: 'Days', value: String(part2Countdown.days) },
                { label: 'Hours', value: part2Countdown.hours.toString().padStart(2, '0') },
                { label: 'Minutes', value: part2Countdown.minutes.toString().padStart(2, '0') },
                { label: 'Seconds', value: part2Countdown.seconds.toString().padStart(2, '0') },
              ].map((unit) => (
                <div
                  key={unit.label}
                  className="flex min-w-[62px] flex-col items-center justify-center rounded-2xl border border-[#3B4B8C]/80 bg-[#070B1E]/85 px-3 py-2 text-center backdrop-blur-sm"
                >
                  <span className="font-mono text-lg font-extrabold text-amber-300 tabular-nums sm:text-xl">
                    {unit.value}
                  </span>
                  <span className="mt-0.5 text-[10px] font-bold tracking-wider text-[#B8C4E8] uppercase">
                    {unit.label}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

