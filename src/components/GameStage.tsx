import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ArrowRight, Gift, Volume2, VolumeX, Zap } from 'lucide-react';
import {
  getCoinById,
  getDoubleMoneyMultiplier,
  getEffectiveClickValue,
  getEffectiveMps,
  getMaxRebirthLevelForTime,
  getNextRebirthThreshold,
  getRebirthMultiplier,
  getUpgradeCost,
  isMaxRebirthLevel,
  REGULAR_COINS,
  UPGRADES,
} from '../game/economy';
import { formatMoney, formatRate, formatWhole } from '../game/format';
import {
  formatRemainingDuration,
  getRemainingBoostMs,
} from '../game/newYearEvent';
import type {
  NavTab,
  NewYearEventConfig,
  PlayerEventProgress,
  PlayerSaveData,
  TempBoostMultiplier,
  UpgradeDefinition,
} from '../game/types';
import { CoinVisual } from './CoinVisual';
import { NewYearBanner } from './NewYearBanner';

interface FloatingGain {
  id: number;
  x: number;
  y: number;
  text: string;
}

interface SparkParticle {
  id: number;
  x: number;
  y: number;
  dx: string;
  dy: string;
  color: string;
}

interface GameStageProps {
  save: PlayerSaveData;
  onCoinClick: () => number;
  onBuyUpgrade: (upgrade: UpgradeDefinition) => void;
  onNavigate: (tab: NavTab) => void;
  canClaimDaily: boolean;
  muted: boolean;
  onToggleMute: () => void;
  claimableAchievementsCount: number;
  eventMultiplier?: number;
  eventName?: string;
  tempBoostMultiplier?: TempBoostMultiplier;
  part2Released?: boolean;
  eventConfig?: NewYearEventConfig | null;
  eventProgress?: PlayerEventProgress | null;
  pendingLocalClicks?: number;
  serverTimeOffsetMs?: number;
  onOpenWheel?: () => void;
  onOpenEventShop?: () => void;
}

export function GameStage({
  save,
  onCoinClick,
  onBuyUpgrade,
  onNavigate,
  canClaimDaily,
  muted,
  onToggleMute,
  claimableAchievementsCount,
  eventMultiplier = 1,
  eventName,
  tempBoostMultiplier = 1,
  part2Released = false,
  eventConfig = null,
  eventProgress = null,
  pendingLocalClicks = 0,
  serverTimeOffsetMs = 0,
  onOpenWheel,
  onOpenEventShop,
}: GameStageProps) {
  const [floats, setFloats] = useState<FloatingGain[]>([]);
  const [sparks, setSparks] = useState<SparkParticle[]>([]);
  const [popKey, setPopKey] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now() + serverTimeOffsetMs);
  const nextIdRef = useRef(1);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tempBoostMultiplier <= 1) return;
    const id = window.setInterval(() => setNowMs(Date.now() + serverTimeOffsetMs), 1000);
    return () => window.clearInterval(id);
  }, [tempBoostMultiplier, serverTimeOffsetMs]);

  const equippedCoin = getCoinById(save.equippedCoinId);
  const perClick = getEffectiveClickValue(save, eventMultiplier, tempBoostMultiplier);
  const perSecond = getEffectiveMps(save, eventMultiplier, tempBoostMultiplier);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const doubleMult = getDoubleMoneyMultiplier(save.hasDoubleMoney);
  const previewMult =
    equippedCoin.multiplier * rebirthMult * doubleMult * eventMultiplier * tempBoostMultiplier;
  const maxRebirthLevel = getMaxRebirthLevelForTime(part2Released);
  const isMaxRebirth = isMaxRebirthLevel(save.rebirthCount, maxRebirthLevel);
  const rebirthThreshold = getNextRebirthThreshold(save.rebirthCount, maxRebirthLevel);
  const rebirthPct = isMaxRebirth
    ? 100
    : Math.max(0, Math.min(100, (save.balance / rebirthThreshold) * 100));
  const remainingBoostMs = getRemainingBoostMs(eventProgress, nowMs);

  const spawnFeedback = (relX: number, relY: number, gain: number) => {
    const idBase = nextIdRef.current;
    nextIdRef.current += 10;

    setFloats((prev) => [
      ...prev.slice(-14),
      {
        id: idBase,
        x: relX,
        y: relY,
        text: `+${formatMoney(gain)}`,
      },
    ]);

    const newSparks: SparkParticle[] = Array.from({ length: 7 }).map((_, idx) => {
      const angle = (Math.PI * 2 * idx) / 7 + (Math.random() - 0.5) * 0.45;
      const dist = 46 + Math.random() * 44;
      return {
        id: idBase + idx + 1,
        x: relX,
        y: relY,
        dx: `${Math.cos(angle) * dist}px`,
        dy: `${Math.sin(angle) * dist - 14}px`,
        color:
          idx % 3 === 0
            ? '#FBBF24'
            : idx % 3 === 1
              ? '#60A5FA'
              : '#C084FC',
      };
    });

    setSparks((prev) => [...prev.slice(-28), ...newSparks]);
    setPopKey((k) => k + 1);

    window.setTimeout(() => {
      setFloats((prev) => prev.filter((f) => f.id !== idBase));
    }, 840);
    window.setTimeout(() => {
      const sparkIds = new Set(newSparks.map((s) => s.id));
      setSparks((prev) => prev.filter((s) => !sparkIds.has(s.id)));
    }, 600);
  };

  const handlePointerTap = (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const gain = onCoinClick();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const relX = event.clientX - rect.left + (Math.random() - 0.5) * 20;
    const relY = event.clientY - rect.top - 10;
    spawnFeedback(relX, relY, gain);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      const gain = onCoinClick();
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      spawnFeedback(
        rect.width / 2 + (Math.random() - 0.5) * 34,
        rect.height * 0.42,
        gain
      );
    }
  };

  const ownedRegularCount = REGULAR_COINS.filter((c) => save.ownedCoinIds.includes(c.id)).length;
  const nextLockedCoin = REGULAR_COINS.find((c) => !save.ownedCoinIds.includes(c.id));

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 pb-24 pt-5 sm:px-6 md:space-y-6 md:pb-12 md:pt-7">
      {eventConfig && onOpenWheel && onOpenEventShop && (
        <NewYearBanner
          eventConfig={eventConfig}
          eventProgress={eventProgress}
          pendingLocalClicks={pendingLocalClicks}
          serverTimeOffsetMs={serverTimeOffsetMs}
          onOpenWheel={onOpenWheel}
          onOpenEventShop={onOpenEventShop}
        />
      )}

      <div className="grid items-stretch gap-6 lg:grid-cols-[1.35fr_0.95fr] lg:gap-8">
        {/* Dominant Centerpiece Coin Stage */}
        <section className="coin-stage-surface order-1 relative flex flex-col items-center justify-between overflow-hidden rounded-[2rem] border border-[#2D3B73]/90 bg-[#0D1433]/88 px-5 py-7 shadow-[0_22px_54px_-24px_rgba(2,6,23,0.75)] backdrop-blur-sm sm:px-8 sm:py-9">
          {/* Quiet top corner audio toggle */}
          <div className="flex w-full items-center justify-between gap-4">
            <div className="text-xs font-medium text-[#B8C4E8]">
              <span className="font-semibold text-white">{equippedCoin.name}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span>{equippedCoin.category}</span>
              <span className="mx-1.5" aria-hidden="true">·</span>
              <span className="font-bold text-amber-300">{equippedCoin.multiplier.toLocaleString()}× multiplier</span>
            </div>
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
              className="inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[#34437E] bg-[#141D45] text-[#CBD5F5] transition hover:border-amber-400/60 hover:text-white"
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>

          {/* Balance Hero */}
          <div className="mt-4 text-center">
            <p className="text-sm font-medium text-[#A8B4DC]">Balance</p>
            <div
              className="font-mono mt-1 text-4xl font-bold tracking-tight tabular-nums text-white drop-shadow-[0_0_24px_rgba(251,191,36,0.2)] sm:text-5xl md:text-6xl"
              title={formatMoney(save.balance, false)}
            >
              {formatMoney(save.balance)}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-sm text-[#B8C4E8] tabular-nums">
              <span className="font-semibold text-amber-300">
                +{formatMoney(perClick)} per click
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-sky-200">
                {formatRate(perSecond)}
              </span>
              {rebirthMult > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-violet-200">
                    {isMaxRebirth ? `x${rebirthMult} MAX rebirth` : `${rebirthMult}× rebirth`}
                  </span>
                </>
              )}
              {save.hasDoubleMoney && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-emerald-300">2× Pass</span>
                </>
              )}
              {eventMultiplier > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-sky-300">
                    {eventMultiplier}× {eventName || 'Event'}
                  </span>
                </>
              )}
              {tempBoostMultiplier > 1 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-500/20 px-2.5 py-0.5 text-xs font-extrabold text-amber-200 tabular-nums">
                  <Zap className="h-3 w-3 text-amber-300" />
                  {tempBoostMultiplier}× Boost · {formatRemainingDuration(remainingBoostMs)}
                </span>
              )}
            </div>
          </div>

          {/* Interactive Clickable Coin Area */}
          <div
            ref={stageRef}
            className="relative my-6 flex min-h-[250px] w-full flex-1 items-center justify-center sm:my-7 sm:min-h-[300px]"
          >
            {/* Radial spark particles */}
            {sparks.map((spark) => (
              <span
                key={spark.id}
                aria-hidden="true"
                className="animate-coin-spark pointer-events-none absolute h-2.5 w-2.5 rounded-full"
                style={{
                  left: spark.x,
                  top: spark.y,
                  backgroundColor: spark.color,
                  ['--dx' as string]: spark.dx,
                  ['--dy' as string]: spark.dy,
                }}
              />
            ))}

            {/* Floating +$money feedback */}
            {floats.map((item) => (
              <span
                key={item.id}
                aria-hidden="true"
                className="animate-coin-float font-mono pointer-events-none absolute z-20 whitespace-nowrap text-xl font-bold tabular-nums text-amber-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] sm:text-2xl"
                style={{ left: item.x, top: item.y }}
              >
                {item.text}
              </span>
            ))}

            <button
              type="button"
              onPointerDown={handlePointerTap}
              onKeyDown={handleKeyDown}
              aria-label={`Click ${equippedCoin.name} to earn ${formatMoney(perClick)}`}
              className="group relative cursor-pointer touch-manipulation rounded-full outline-none transition-transform duration-100 hover:scale-[1.03] active:scale-[0.95] focus-visible:ring-4 focus-visible:ring-amber-400/60"
            >
              <div className="animate-coin-bob">
                <div key={popKey} className={popKey > 0 ? 'animate-coin-pop' : ''}>
                  <CoinVisual coin={equippedCoin} size="hero" animated />
                </div>
              </div>
            </button>
          </div>

          <p className="text-xs font-medium text-[#A8B4DC]">
            Tap the coin or press Space to earn · {formatWhole(save.totalClicks)} total clicks
          </p>
        </section>

        {/* Quick Upgrades — directly below the main coin-clicking card on mobile & desktop */}
        <section className="order-2 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/90 p-5 shadow-[0_14px_36px_rgba(2,6,23,0.45)] backdrop-blur-sm sm:p-6 lg:order-3 lg:col-span-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#222D5C] pb-3.5">
            <div className="flex items-baseline gap-2">
              <h2 className="font-display text-xl font-bold text-white">
                Quick Upgrades
              </h2>
              <span className="text-xs font-medium text-[#A8B4DC] tabular-nums">
                {UPGRADES.length} available
              </span>
            </div>
            <p className="font-mono text-xs font-semibold tabular-nums text-amber-300">
              Balance {formatMoney(save.balance)}
            </p>
          </div>

          <div className="mt-4 grid max-h-[420px] gap-3 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2 lg:grid-cols-3">
            {UPGRADES.map((upgrade) => {
              const levels =
                upgrade.kind === 'click' ? save.clickUpgradeLevels : save.mpsUpgradeLevels;
              const currentLevel = levels[upgrade.id] || 0;
              const isMaxed = currentLevel >= upgrade.maxLevel;
              const cost = isMaxed ? 0 : getUpgradeCost(upgrade, currentLevel);
              const canAfford = !isMaxed && save.balance >= cost;
              const gainText =
                upgrade.kind === 'click'
                  ? `+${formatMoney(upgrade.baseGain * previewMult)}/click`
                  : `+${formatRate(upgrade.baseGain * previewMult)}`;

              return (
                <div
                  key={upgrade.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[#26336B] bg-[#090E26]/80 p-4 transition hover:border-[#4B5EA8]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          upgrade.kind === 'click' ? 'text-amber-300' : 'text-sky-300'
                        }`}
                      >
                        {upgrade.kind === 'click' ? 'Click Power' : 'Money Per Second'}
                      </span>
                      <span className="font-mono text-xs font-medium tabular-nums text-[#A8B4DC]">
                        Lv. {currentLevel}/{upgrade.maxLevel}
                      </span>
                    </div>
                    <h3 className="font-display mt-1 truncate text-base font-bold text-white">
                      {upgrade.name}
                    </h3>
                    <p className="font-mono mt-0.5 text-xs font-semibold tabular-nums text-[#E2E8F0]">
                      {gainText}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onBuyUpgrade(upgrade)}
                    disabled={!canAfford}
                    className={`w-full whitespace-nowrap rounded-xl px-3.5 py-2 font-mono text-xs font-bold tabular-nums transition ${
                      isMaxed
                        ? 'cursor-default bg-[#1A244A] text-[#8E9DC9]'
                        : canAfford
                          ? upgrade.kind === 'click'
                            ? 'cursor-pointer bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] hover:brightness-110'
                            : 'cursor-pointer bg-sky-500 text-white hover:bg-sky-400'
                          : 'cursor-not-allowed bg-[#141D42] text-[#7D8CB8]'
                    }`}
                  >
                    {isMaxed ? 'Max Level' : `Buy · ${formatMoney(cost)}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Companion Action Rail */}
        <aside className="order-3 flex flex-col gap-6 lg:order-2">
          {/* Next Coin Unlock Preview */}
          <div className="flex flex-1 flex-col justify-between rounded-3xl border border-[#2D3B73] bg-[#0D1433]/90 p-6 shadow-[0_14px_36px_rgba(2,6,23,0.45)] backdrop-blur-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">
                Coin Collection
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('coins')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap text-xs font-semibold text-amber-300 transition hover:text-amber-200"
              >
                {ownedRegularCount} / {REGULAR_COINS.length} owned
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {nextLockedCoin ? (
              <button
                type="button"
                onClick={() => onNavigate('coins')}
                className="mt-4 flex w-full cursor-pointer items-center gap-4 rounded-2xl border border-[#26336B] bg-[#090E26]/80 p-3.5 text-left transition hover:border-[#4B5EA8]"
              >
                <CoinVisual coin={nextLockedCoin} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-white">
                    Next: {nextLockedCoin.name}
                  </div>
                  <div className="mt-0.5 text-xs text-[#A8B4DC] tabular-nums">
                    {nextLockedCoin.category} · {nextLockedCoin.multiplier}× income · {formatMoney(nextLockedCoin.price)}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1C2654]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-all duration-300"
                      style={{
                        width: `${Math.min(100, (save.balance / nextLockedCoin.price) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              </button>
            ) : (
              <p className="mt-4 text-sm text-[#B8C4E8]">
                All {REGULAR_COINS.length} classic collectible coins unlocked. You have completed the mint!
              </p>
            )}
          </div>

          {/* Progression & Daily Reward Card */}
          <div className="flex flex-1 flex-col justify-between rounded-3xl border border-[#2D3B73] bg-[#0D1433]/90 p-6 shadow-[0_14px_36px_rgba(2,6,23,0.45)] backdrop-blur-sm">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-white">
                  {isMaxRebirth ? 'MAX REBIRTH' : 'Rebirth Progress'}
                </h2>
                <span className="font-mono text-xs font-semibold tabular-nums text-violet-300">
                  {isMaxRebirth ? `x${rebirthMult} EVERYTHING` : `${rebirthPct.toFixed(0)}%`}
                </span>
              </div>
              <p className="mt-1 text-xs text-[#A8B4DC] tabular-nums">
                {isMaxRebirth
                  ? part2Released
                    ? `Level ${maxRebirthLevel}/${maxRebirthLevel} reached · More rebirths coming soon!`
                    : `Level ${maxRebirthLevel}/${maxRebirthLevel} reached · Rebirths 11–15 unlock Dec 31, 2026!`
                  : `${formatMoney(save.balance)} / ${formatMoney(rebirthThreshold)} · ${save.rebirthCount}/${maxRebirthLevel} rebirths`}
              </p>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#1C2654]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 via-sky-400 to-amber-300 transition-all duration-300"
                  style={{ width: `${rebirthPct}%` }}
                />
              </div>
            </div>

            {(canClaimDaily || claimableAchievementsCount > 0 || (!isMaxRebirth && rebirthPct >= 100)) && (
              <button
                type="button"
                onClick={() => onNavigate('achievements')}
                className="mt-5 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-400/45 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/25"
              >
                <Gift className="h-4 w-4" />
                {canClaimDaily
                  ? 'Claim Daily Reward'
                  : !isMaxRebirth && rebirthPct >= 100
                    ? 'Ready to Rebirth'
                    : `Claim ${claimableAchievementsCount} Achievement${claimableAchievementsCount === 1 ? '' : 's'}`}
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* Clean full-width bottom stat strip */}
      <section className="mt-6 grid grid-cols-2 gap-4 rounded-3xl border border-[#2D3B73]/70 bg-[#0A0F28]/75 p-5 sm:grid-cols-4">
        <div>
          <p className="text-xs font-medium text-[#A8B4DC]">Lifetime Earnings</p>
          <p className="font-mono mt-1 text-lg font-bold tabular-nums text-white">
            {formatMoney(save.lifetimeEarnings)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[#A8B4DC]">Total Clicks</p>
          <p className="font-mono mt-1 text-lg font-bold tabular-nums text-white">
            {formatWhole(save.totalClicks)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[#A8B4DC]">Coin Multiplier</p>
          <p className="font-mono mt-1 text-lg font-bold tabular-nums text-amber-300">
            {equippedCoin.multiplier.toLocaleString()}×
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-[#A8B4DC]">Login Streak</p>
          <p className="font-mono mt-1 text-lg font-bold tabular-nums text-white">
            {save.loginStreak} {save.loginStreak === 1 ? 'day' : 'days'}
          </p>
        </div>
      </section>
    </div>
  );
}
