import { useState } from 'react';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import {
  COIN_CATEGORIES,
  COINS,
  getEffectiveClickValue,
  getEffectiveMps,
  REGULAR_COINS,
} from '../game/economy';
import { formatMoney, formatRate } from '../game/format';
import type {
  CoinCategory,
  CoinDefinition,
  PlayerSaveData,
  TempBoostMultiplier,
} from '../game/types';
import { CoinVisual } from './CoinVisual';

interface CoinShopViewProps {
  save: PlayerSaveData;
  eventMultiplier?: number;
  tempBoostMultiplier?: TempBoostMultiplier;
  ownedEventCoinIds?: string[];
  equippingCoinId?: string | null;
  onBuyCoin: (coin: CoinDefinition) => void;
  onEquipCoin: (coinId: string) => void | Promise<{ ok: boolean; reason?: string }>;
  onOpenPremiumShop?: () => void;
}

export function CoinShopView({
  save,
  eventMultiplier = 1,
  tempBoostMultiplier = 1,
  ownedEventCoinIds = [],
  equippingCoinId = null,
  onBuyCoin,
  onEquipCoin,
  onOpenPremiumShop,
}: CoinShopViewProps) {
  const [category, setCategory] = useState<'All' | CoinCategory>('All');
  const [previewCoin, setPreviewCoin] = useState<CoinDefinition | null>(null);
  const [equipError, setEquipError] = useState<string | null>(null);

  const handleEquipClick = async (coinId: string): Promise<boolean> => {
    setEquipError(null);
    const res = await onEquipCoin(coinId);
    if (res && !res.ok) {
      setEquipError(res.reason || 'Failed to equip coin. Please try again.');
      return false;
    }
    return true;
  };

  const ownedPremiumCoins = COINS.filter(
    (c) => c.isPremium && save.ownedCoinIds.includes(c.id)
  );
  const ownedEventCoins = COINS.filter(
    (c) => c.isEvent && (save.ownedCoinIds.includes(c.id) || ownedEventCoinIds.includes(c.id))
  );
  const catalogCoins = [...REGULAR_COINS, ...ownedEventCoins, ...ownedPremiumCoins];
  const categoryOptions: ('All' | CoinCategory)[] =
    ownedEventCoins.length > 0
      ? ['All', ...COIN_CATEGORIES, 'Event']
      : ['All', ...COIN_CATEGORIES];
  const visibleCoins = catalogCoins.filter(
    (c) => category === 'All' || c.category === category
  );
  const ownedRegularCount = REGULAR_COINS.filter((c) => save.ownedCoinIds.includes(c.id)).length;

  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-white">
            Coin Shop &amp; Index
          </h1>
          <p className="mt-1 text-sm text-[#B8C4E8] tabular-nums">
            {ownedRegularCount} of {REGULAR_COINS.length} classic coins owned
            {ownedEventCoins.length > 0 ? ` · ${ownedEventCoins.length} event owned` : ''}
            {ownedPremiumCoins.length > 0 ? ` · ${ownedPremiumCoins.length} premium owned` : ''}
            {' · '}Balance {formatMoney(save.balance)} · Select any coin to preview
          </p>
        </div>
        {onOpenPremiumShop && (
          <button
            type="button"
            onClick={onOpenPremiumShop}
            className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 self-start rounded-xl border border-amber-400/45 bg-amber-500/15 px-4 py-2 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 sm:self-auto"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Festival &amp; Premium Shop</span>
          </button>
        )}
      </div>

      {/* Category filter bar */}
      <div className="mt-6 flex items-center gap-1.5 overflow-x-auto pb-1">
        {categoryOptions.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`shrink-0 cursor-pointer whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              category === cat
                ? 'bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026]'
                : 'border border-[#2D3B73] bg-[#0E1535] text-[#B8C4E8] hover:border-[#4B5EA8] hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {equipError && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-rose-400/45 bg-rose-500/15 px-4 py-3 text-xs font-semibold text-rose-100"
        >
          <span>{equipError}</span>
          <button
            type="button"
            onClick={() => setEquipError(null)}
            aria-label="Dismiss error"
            className="cursor-pointer rounded-lg p-1 text-rose-200 hover:bg-rose-500/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Collection Grid */}
      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visibleCoins.map((coin) => {
          const owned =
            save.ownedCoinIds.includes(coin.id) || ownedEventCoinIds.includes(coin.id);
          const equipped = save.equippedCoinId === coin.id;
          const canAfford = !coin.isEvent && !coin.isPremium && save.balance >= coin.price;

          return (
            <article
              key={coin.id}
              className={`flex flex-col justify-between rounded-3xl border bg-[#0D1433]/92 p-6 shadow-[0_14px_34px_rgba(2,6,23,0.45)] transition hover:-translate-y-0.5 hover:border-[#4B5EA8] ${
                equipped ? 'border-amber-400 ring-1 ring-amber-400/35' : 'border-[#2D3B73]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-[#A8B4DC]">
                  <span
                    className={`font-bold ${
                      coin.isEvent ? 'text-violet-300' : 'text-amber-300'
                    }`}
                  >
                    {coin.category}
                  </span>
                  <span className="font-mono font-bold tabular-nums text-white">
                    {coin.multiplier.toLocaleString()}× multiplier
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewCoin(coin)}
                  className="my-5 flex w-full cursor-pointer flex-col items-center justify-center rounded-2xl border border-[#222D5C] bg-[#080D24]/70 py-6 transition hover:bg-[#0D1538] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                >
                  <div className={owned ? '' : 'opacity-90'}>
                    <CoinVisual coin={coin} size="lg" animated={equipped} />
                  </div>
                  <span className="mt-3 text-xs font-medium text-[#A8B4DC]">
                    Click to preview
                  </span>
                </button>

                <h2 className="font-display text-xl font-bold text-white">
                  {coin.name}
                </h2>
                <p className="mt-1 text-sm text-[#B8C4E8]">
                  {coin.description}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#222D5C] pt-4">
                <div className="text-xs text-[#A8B4DC]">
                  {equipped ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                      <Check className="h-3.5 w-3.5" />
                      Equipped
                    </span>
                  ) : owned ? (
                    <span className="font-semibold text-emerald-300">Owned</span>
                  ) : (
                    <span className="inline-flex items-center gap-1 font-mono font-semibold tabular-nums text-white">
                      <Lock className="h-3.5 w-3.5 text-[#8D9CC7]" />
                      {formatMoney(coin.price)}
                    </span>
                  )}
                </div>

                {equipped ? (
                  <button
                    type="button"
                    disabled
                    className="rounded-xl border border-amber-400/40 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-200"
                  >
                    Active
                  </button>
                ) : owned ? (
                  <button
                    type="button"
                    disabled={Boolean(equippingCoinId)}
                    onClick={() => void handleEquipClick(coin.id)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold text-white transition ${
                      equippingCoinId === coin.id
                        ? 'cursor-wait bg-sky-600/70'
                        : equippingCoinId
                          ? 'cursor-not-allowed bg-sky-500/40 opacity-60'
                          : 'cursor-pointer bg-sky-500 hover:bg-sky-400'
                    }`}
                  >
                    {equippingCoinId === coin.id ? 'Equipping…' : 'Equip'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => onBuyCoin(coin)}
                    className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                      canAfford
                        ? 'cursor-pointer bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] hover:brightness-110'
                        : 'cursor-not-allowed bg-[#151E46] text-[#7D8CB8]'
                    }`}
                  >
                    Buy Coin
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Live Preview Modal */}
      {previewCoin && (() => {
        const owned =
          save.ownedCoinIds.includes(previewCoin.id) ||
          ownedEventCoinIds.includes(previewCoin.id);
        const equipped = save.equippedCoinId === previewCoin.id;
        const canAfford =
          !previewCoin.isEvent && !previewCoin.isPremium && save.balance >= previewCoin.price;
        const previewSave = { ...save, equippedCoinId: previewCoin.id };
        const estClick = getEffectiveClickValue(previewSave, eventMultiplier, tempBoostMultiplier);
        const estMps = getEffectiveMps(previewSave, eventMultiplier, tempBoostMultiplier);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/80 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="coin-preview-title"
            onClick={() => setPreviewCoin(null)}
          >
            <div
              className="animate-modal-rise w-full max-w-md rounded-3xl border border-[#3B4B8C] bg-[#0D1433] p-7 text-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    {previewCoin.category} coin preview
                  </p>
                  <h2
                    id="coin-preview-title"
                    className="font-display mt-1 text-2xl font-bold text-white"
                  >
                    {previewCoin.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewCoin(null)}
                  aria-label="Close coin preview"
                  className="cursor-pointer rounded-lg p-1.5 text-[#A8B4DC] transition hover:bg-[#192352] hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="coin-stage-surface my-5 flex items-center justify-center rounded-2xl border border-[#222D5C] py-8">
                <div className="animate-coin-bob">
                  <CoinVisual coin={previewCoin} size="lg" animated />
                </div>
              </div>

              <p className="text-sm text-[#B8C4E8]">{previewCoin.description}</p>

              <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#222D5C] py-4 text-center">
                <div>
                  <p className="text-[11px] text-[#A8B4DC]">Multiplier</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-amber-300">
                    {previewCoin.multiplier.toLocaleString()}×
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#A8B4DC]">Per Click</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-white">
                    {formatMoney(estClick)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#A8B4DC]">Passive</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-sky-200">
                    {formatRate(estMps)}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewCoin(null)}
                  className="flex-1 cursor-pointer rounded-xl border border-[#34437E] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#18224E]"
                >
                  Close
                </button>
                {equipped ? (
                  <button
                    type="button"
                    disabled
                    className="flex-1 rounded-xl border border-amber-400/40 bg-amber-500/20 px-4 py-2.5 text-sm font-semibold text-amber-200"
                  >
                    Currently Equipped
                  </button>
                ) : owned ? (
                  <button
                    type="button"
                    disabled={Boolean(equippingCoinId)}
                    onClick={async () => {
                      const ok = await handleEquipClick(previewCoin.id);
                      if (ok) setPreviewCoin(null);
                    }}
                    className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-white transition ${
                      equippingCoinId === previewCoin.id
                        ? 'cursor-wait bg-sky-600/70'
                        : equippingCoinId
                          ? 'cursor-not-allowed bg-sky-500/40 opacity-60'
                          : 'cursor-pointer bg-sky-500 hover:bg-sky-400'
                    }`}
                  >
                    {equippingCoinId === previewCoin.id ? 'Equipping…' : 'Equip Coin'}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!canAfford}
                    onClick={() => {
                      onBuyCoin(previewCoin);
                      setPreviewCoin(null);
                    }}
                    className={`flex-1 rounded-xl px-4 py-2.5 font-mono text-sm font-bold tabular-nums transition ${
                      canAfford
                        ? 'cursor-pointer bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] hover:brightness-110'
                        : 'cursor-not-allowed bg-[#151E46] text-[#7D8CB8]'
                    }`}
                  >
                    {canAfford
                      ? `Buy ${formatMoney(previewCoin.price)}`
                      : `Need ${formatMoney(previewCoin.price - save.balance)}`}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
