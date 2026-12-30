import React, { useMemo, useState } from 'react';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import {
  EVENT_SHOP_COINS,
  getEffectiveClickValue,
  getEffectiveMps,
} from '../game/economy';
import { formatMoney, formatRate } from '../game/format';
import { isNewYearEventLive } from '../game/newYearEvent';
import type {
  CoinDefinition,
  NewYearEventConfig,
  PlayerEventProgress,
  PlayerSaveData,
  TempBoostMultiplier,
} from '../game/types';
import { CoinVisual } from './CoinVisual';

interface NewYearShopSectionProps {
  save: PlayerSaveData;
  eventConfig: NewYearEventConfig;
  eventProgress: PlayerEventProgress | null;
  eventMultiplier: number;
  tempBoostMultiplier: TempBoostMultiplier;
  serverTimeOffsetMs: number;
  onBuyEventCoin: (coinId: string) => Promise<{ ok: boolean; reason?: string }>;
  onEquipCoin: (coinId: string) => void | Promise<{ ok: boolean; reason?: string }>;
  equippingCoinId?: string | null;
}

export const NewYearShopSection: React.FC<NewYearShopSectionProps> = ({
  save,
  eventConfig,
  eventProgress,
  eventMultiplier,
  tempBoostMultiplier,
  serverTimeOffsetMs,
  onBuyEventCoin,
  onEquipCoin,
  equippingCoinId = null,
}) => {
  const [selectedCoin, setSelectedCoin] = useState<CoinDefinition | null>(null);
  const [buyingId, setBuyingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const handleEquipClick = async (coinId: string): Promise<boolean> => {
    setFeedback(null);
    const res = await onEquipCoin(coinId);
    if (res && !res.ok) {
      setFeedback({ kind: 'error', text: res.reason || 'Failed to equip coin.' });
      return false;
    }
    return true;
  };

  const isLive = isNewYearEventLive(eventConfig, Date.now() + serverTimeOffsetMs);
  const fireworksBalance = eventProgress?.fireworksBalance ?? 0;

  const ownedSet = useMemo(() => {
    const s = new Set(save.ownedCoinIds);
    for (const id of eventProgress?.ownedEventCoinIds || []) s.add(id);
    return s;
  }, [save.ownedCoinIds, eventProgress?.ownedEventCoinIds]);

  const handleBuy = async (coin: CoinDefinition) => {
    if (!isLive || buyingId || ownedSet.has(coin.id)) return;
    setFeedback(null);
    setBuyingId(coin.id);
    const res = await onBuyEventCoin(coin.id);
    setBuyingId(null);
    if (!res.ok) {
      setFeedback({ kind: 'error', text: res.reason || 'Purchase failed.' });
      return;
    }
    setFeedback({ kind: 'success', text: `Unlocked ${coin.name}! Equip it anytime.` });
  };

  return (
    <div className="space-y-4">
      {/* Header & Balance Card */}
      <div className="flex flex-col gap-3 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-4 shadow-[0_14px_36px_rgba(2,6,23,0.45)] sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-violet-200 uppercase">
            <Sparkles className="h-3 w-3 text-amber-300" />
            New Year&apos;s Fireworks Shop
          </span>
          <h3 className="font-display mt-1.5 text-xl font-extrabold text-white">
            Exclusive Festival Coins
          </h3>
          <p className="mt-0.5 text-xs text-[#B8C4E8] sm:text-sm">
            Spend Fireworks earned every 250 clicks or from the New Year&apos;s Wheel. Coins stay yours permanently.
          </p>
        </div>

        <div className="shrink-0 rounded-2xl border border-amber-400/45 bg-[#080D24]/85 px-4 py-3 text-right">
          <div className="text-[11px] font-semibold tracking-wider text-amber-200/80 uppercase">
            Fireworks Balance
          </div>
          <div className="font-mono mt-0.5 text-2xl font-extrabold text-amber-300 tabular-nums">
            {fireworksBalance.toLocaleString()}
          </div>
        </div>
      </div>

      {!isLive && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-100">
          <Lock className="h-4 w-4 shrink-0 text-rose-300" />
          The festival has ended — new purchases are closed, but you can still equip any event coins you own.
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-semibold ${
            feedback.kind === 'success'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
              : 'border-rose-400/40 bg-rose-500/15 text-rose-100'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Coin Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {EVENT_SHOP_COINS.map((coin) => {
          const isOwned = ownedSet.has(coin.id);
          const isEquipped = save.equippedCoinId === coin.id;
          const price = coin.fireworksPrice ?? 0;
          const canAfford = fireworksBalance >= price;
          const isBuying = buyingId === coin.id;

          return (
            <article
              key={coin.id}
              className={`flex flex-col rounded-3xl border p-4 transition ${
                isEquipped
                  ? 'border-amber-400/75 bg-[#161F4A] shadow-[0_0_24px_rgba(251,191,36,0.2)]'
                  : 'border-[#2D3B73] bg-[#0E1535]/90 hover:border-[#4B5EA8]'
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedCoin(coin)}
                className="group flex cursor-pointer flex-col items-center rounded-2xl bg-[#080D24]/60 px-3 py-4 transition hover:bg-[#0B1230]"
              >
                <div className="transition duration-200 group-hover:scale-105">
                  <CoinVisual coin={coin} size="md" animated={isEquipped} />
                </div>
                <span className="mt-2 font-mono text-xs font-extrabold text-amber-300 tabular-nums">
                  {coin.multiplier.toLocaleString()}× Everything
                </span>
              </button>

              <div className="mt-3 flex-1 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <h4 className="font-display text-sm font-extrabold text-white">
                    {coin.name}
                  </h4>
                  {coin.eventSource === 'both' && (
                    <span className="shrink-0 rounded-full border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                      Shop / 0.5%
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-[11px] leading-relaxed text-[#A8B4DC]">
                  {coin.description}
                </p>
              </div>

              <div className="mt-3.5 space-y-2">
                {!isOwned && (
                  <div className="flex items-center justify-between rounded-xl border border-[#28356B] bg-[#080D24]/70 px-3 py-1.5 text-xs">
                    <span className="text-[#93A4D1]">Price</span>
                    <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-300 tabular-nums">
                      <Sparkles className="h-3 w-3" />
                      {price.toLocaleString()}
                    </span>
                  </div>
                )}

                {isEquipped ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3 py-2 text-xs font-extrabold text-amber-200"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Equipped
                  </button>
                ) : isOwned ? (
                  <button
                    type="button"
                    disabled={Boolean(equippingCoinId)}
                    onClick={() => void handleEquipClick(coin.id)}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-sky-100 ring-1 ring-sky-400/40 transition ${
                      equippingCoinId === coin.id
                        ? 'cursor-wait bg-sky-600/35'
                        : equippingCoinId
                          ? 'cursor-not-allowed bg-sky-500/15 opacity-60'
                          : 'cursor-pointer bg-sky-500/25 hover:bg-sky-500/35'
                    }`}
                  >
                    {equippingCoinId === coin.id ? 'Equipping…' : 'Equip Coin'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isLive || !canAfford || isBuying}
                    onClick={() => void handleBuy(coin)}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                      !isLive
                        ? 'cursor-not-allowed bg-[#1A244A] text-[#7D8CB8]'
                        : isBuying
                          ? 'cursor-wait bg-violet-600/60 text-white'
                          : !canAfford
                            ? 'cursor-not-allowed border border-[#32417A] bg-[#131B40] text-[#7D8CB8]'
                            : 'cursor-pointer bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] hover:brightness-110 active:scale-[0.98]'
                    }`}
                  >
                    {!isLive
                      ? 'Event Closed'
                      : isBuying
                        ? 'Purchasing…'
                        : !canAfford
                          ? `Need ${(price - fireworksBalance).toLocaleString()} More`
                          : 'Buy Coin'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Preview Modal */}
      {selectedCoin && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCoin(null);
          }}
        >
          <div className="animate-modal-rise relative w-full max-w-md rounded-3xl border border-[#3B4B8C] bg-[#0D1433] p-5 text-[#F8FAFC] shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
            <button
              type="button"
              onClick={() => setSelectedCoin(null)}
              aria-label="Close coin preview"
              className="absolute top-4 right-4 flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-[#3B4B8C] bg-[#161F47] text-[#CBD5F5] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-col items-center pt-2 text-center">
              <CoinVisual coin={selectedCoin} size="lg" animated />
              <h4 className="font-display mt-3 text-xl font-extrabold text-white">
                {selectedCoin.name}
              </h4>
              <span className="mt-1 font-mono text-sm font-extrabold text-amber-300 tabular-nums">
                {selectedCoin.multiplier.toLocaleString()}× Multiplier
              </span>
              <p className="mt-2 text-xs leading-relaxed text-[#B8C4E8]">
                {selectedCoin.description}
              </p>
            </div>

            {(() => {
              const previewSave = { ...save, equippedCoinId: selectedCoin.id };
              const nextClick = getEffectiveClickValue(previewSave, eventMultiplier, tempBoostMultiplier);
              const nextMps = getEffectiveMps(previewSave, eventMultiplier, tempBoostMultiplier);
              return (
                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <div className="rounded-2xl border border-[#2D3B73] bg-[#080D24]/75 p-3 text-center">
                    <div className="text-[10px] font-semibold tracking-wider text-[#93A4D1] uppercase">
                      Per Click
                    </div>
                    <div className="font-mono mt-0.5 text-sm font-bold text-amber-300 tabular-nums">
                      {formatMoney(nextClick)}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[#2D3B73] bg-[#080D24]/75 p-3 text-center">
                    <div className="text-[10px] font-semibold tracking-wider text-[#93A4D1] uppercase">
                      Per Second
                    </div>
                    <div className="font-mono mt-0.5 text-sm font-bold text-sky-300 tabular-nums">
                      {formatRate(nextMps)}
                    </div>
                  </div>
                </div>
              );
            })()}

            {ownedSet.has(selectedCoin.id) && (
              <div className="mt-4">
                {save.equippedCoinId === selectedCoin.id ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-4 py-2.5 text-xs font-extrabold text-amber-200"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Currently Equipped
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(equippingCoinId)}
                    onClick={async () => {
                      const ok = await handleEquipClick(selectedCoin.id);
                      if (ok) setSelectedCoin(null);
                    }}
                    className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition ${
                      equippingCoinId === selectedCoin.id
                        ? 'cursor-wait bg-sky-600/70'
                        : equippingCoinId
                          ? 'cursor-not-allowed bg-sky-500/40 opacity-60'
                          : 'cursor-pointer bg-sky-500 hover:bg-sky-400'
                    }`}
                  >
                    {equippingCoinId === selectedCoin.id ? 'Equipping…' : 'Equip Coin'}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
