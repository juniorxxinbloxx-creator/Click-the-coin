import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  COINS,
  getEffectiveClickValue,
  getEffectiveMps,
  PREMIUM_PRODUCTS,
} from '../game/economy';
import { formatMoney, formatRate } from '../game/format';
import type {
  CoinDefinition,
  NewYearEventConfig,
  PaymentRecordView,
  PaymentStatusResponse,
  PlayerEventProgress,
  PlayerSaveData,
  PremiumProductDefinition,
  PremiumProductId,
  PreparedWidgetCheckout,
  TempBoostMultiplier,
} from '../game/types';
import {
  fetchMyPaymentRecords,
  preparePataWidgetCheckout,
  verifyPataPaymentOnServer,
} from '../lib/adminService';
import type { WheelSpinResponse } from '../lib/eventService';
import { CoinVisual } from './CoinVisual';
import { NewYearShopSection } from './NewYearShopSection';
import { NewYearWheelPanel } from './NewYearWheelModal';
import { PataCheckoutWidget } from './PataCheckoutWidget';

export type ShopSectionTab = 'event_shop' | 'wheel' | 'premium';

interface PremiumShopViewProps {
  save: PlayerSaveData;
  currentUserUid: string | null;
  paymentStatus: PaymentStatusResponse;
  shopEnabled: boolean;
  isAdminOwner: boolean;
  isSignedIn: boolean;
  eventMultiplier: number;
  tempBoostMultiplier?: TempBoostMultiplier;
  eventConfig: NewYearEventConfig;
  eventProgress: PlayerEventProgress | null;
  serverTimeOffsetMs: number;
  initialSection?: ShopSectionTab;
  onBuyEventCoin: (coinId: string) => Promise<{ ok: boolean; reason?: string }>;
  onSpinWheel: () => Promise<WheelSpinResponse>;
  onEquipCoin: (coinId: string) => void | Promise<{ ok: boolean; reason?: string }>;
  equippingCoinId?: string | null;
  onPromptSignIn: () => void;
  onNotify: (message: string) => void;
}

export function PremiumShopView({
  save,
  currentUserUid,
  paymentStatus,
  shopEnabled,
  isAdminOwner,
  isSignedIn,
  eventMultiplier,
  tempBoostMultiplier = 1,
  eventConfig,
  eventProgress,
  serverTimeOffsetMs,
  initialSection = 'event_shop',
  onBuyEventCoin,
  onSpinWheel,
  onEquipCoin,
  equippingCoinId = null,
  onPromptSignIn,
  onNotify,
}: PremiumShopViewProps) {
  const [sectionTab, setSectionTab] = useState<ShopSectionTab>(initialSection);

  useEffect(() => {
    setSectionTab(initialSection);
  }, [initialSection]);
  const [previewCoin, setPreviewCoin] = useState<CoinDefinition | null>(null);
  const [busyProductId, setBusyProductId] = useState<PremiumProductId | null>(null);
  const [checkoutBanner, setCheckoutBanner] = useState<{
    tone: 'success' | 'pending' | 'failed' | 'cancelled' | 'info';
    title: string;
    message: string;
    reference?: string;
  } | null>(null);
  const [paymentRecords, setPaymentRecords] = useState<PaymentRecordView[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [activeWidgetSession, setActiveWidgetSession] = useState<PreparedWidgetCheckout | null>(
    null
  );
  const [verifyingWidget, setVerifyingWidget] = useState(false);

  const loadRecords = useCallback(async () => {
    if (!isSignedIn) {
      setPaymentRecords([]);
      return;
    }
    setRecordsLoading(true);
    try {
      const list = await fetchMyPaymentRecords();
      setPaymentRecords(list);
    } finally {
      setRecordsLoading(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    setActiveWidgetSession(null);
    setCheckoutBanner(null);
    setPaymentRecords([]);
    void loadRecords();
  }, [currentUserUid, loadRecords]);

  // Handle redirect return from Pata Payments. NEVER trusts query params alone — always verifies via backend.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const paymentState = params.get('payment');
    const ref = params.get('ref')?.trim() || '';
    if (!paymentState && !ref) return;
    setSectionTab('premium');

    const cleanUrl = () => {
      const nextUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    };

    if (paymentState === 'cancelled' && !ref) {
      setCheckoutBanner({
        tone: 'cancelled',
        title: 'Payment cancelled',
        message: 'Checkout was cancelled before completion. No items were delivered.',
      });
      cleanUrl();
      return;
    }

    if (!isSignedIn) {
      setCheckoutBanner({
        tone: 'info',
        title: 'Sign in required to verify payment',
        message: 'Please sign in to verify your transaction status securely with the server.',
        reference: ref || undefined,
      });
      return;
    }

    if (!ref) {
      cleanUrl();
      return;
    }

    let active = true;
    setCheckoutBanner({
      tone: 'pending',
      title: 'Verifying payment with server…',
      message: 'Checking transaction status directly with Pata Payments.',
      reference: ref,
    });

    void verifyPataPaymentOnServer(ref)
      .then((res) => {
        if (!active) return;
        cleanUrl();
        void loadRecords();
        if (!res.ok || !res.record) {
          setCheckoutBanner({
            tone: paymentState === 'cancelled' ? 'cancelled' : 'failed',
            title: paymentState === 'cancelled' ? 'Payment cancelled' : 'Payment verification incomplete',
            message: res.reason || 'Could not confirm payment with the server. No product was delivered.',
            reference: ref,
          });
          return;
        }
        const rec = res.record;
        if (rec.paymentStatus === 'succeeded') {
          const deliveryNote =
            rec.deliveryStatus === 'delivered'
              ? `${rec.productName} has been permanently unlocked on your account.`
              : rec.deliveryStatus === 'blocked_duplicate'
                ? `${rec.productName} is already active on your account (duplicate delivery blocked).`
                : `Payment verified, but automatic database delivery is waiting for server-side writer configuration.`;
          setCheckoutBanner({
            tone: rec.deliveryStatus === 'pending_server_writer' ? 'pending' : 'success',
            title:
              rec.deliveryStatus === 'pending_server_writer'
                ? 'Payment verified — awaiting delivery setup'
                : 'Payment successful',
            message: deliveryNote,
            reference: rec.reference,
          });
          onNotify(deliveryNote);
        } else if (rec.paymentStatus === 'pending' || rec.paymentStatus === 'created') {
          setCheckoutBanner({
            tone: 'pending',
            title: 'Payment pending confirmation',
            message: `${rec.productName} has not been delivered yet. Check back once Pata confirms the payment.`,
            reference: rec.reference,
          });
        } else if (rec.paymentStatus === 'cancelled') {
          setCheckoutBanner({
            tone: 'cancelled',
            title: 'Payment cancelled',
            message: 'The transaction was cancelled. No items were delivered.',
            reference: rec.reference,
          });
        } else {
          setCheckoutBanner({
            tone: 'failed',
            title: 'Payment failed',
            message: rec.failureReason || 'The payment could not be completed. No items were delivered.',
            reference: rec.reference,
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setCheckoutBanner({
          tone: 'failed',
          title: 'Verification error',
          message: 'Unable to reach the server to verify this payment. No product was granted.',
          reference: ref,
        });
      });

    return () => {
      active = false;
    };
  }, [isSignedIn, loadRecords, onNotify]);

  const isOwned = (product: PremiumProductDefinition): boolean => {
    if (product.id === 'x2_money') return save.hasDoubleMoney === true;
    return product.coinId ? save.ownedCoinIds.includes(product.coinId) : false;
  };

  const handleCheckoutAttempt = async (product: PremiumProductDefinition) => {
    setCheckoutBanner(null);
    if (!isSignedIn) {
      onPromptSignIn();
      return;
    }
    if (!paymentStatus.enabled) {
      setCheckoutBanner({
        tone: 'info',
        title: 'Checkout disabled',
        message: paymentStatus.message,
      });
      return;
    }

    setBusyProductId(product.id);
    try {
      const res = await preparePataWidgetCheckout(product.id, save.username);
      if (res.ok && res.session) {
        setActiveWidgetSession(res.session);
        void loadRecords();
        return;
      }
      const message = res.reason || 'Unable to prepare Pata checkout right now.';
      setCheckoutBanner({
        tone: 'failed',
        title: 'Checkout unavailable',
        message,
      });
      onNotify(message);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach payment verification server.';
      setCheckoutBanner({
        tone: 'failed',
        title: 'Checkout error',
        message,
      });
    } finally {
      setBusyProductId(null);
    }
  };

  const handleVerifyWidgetPayment = async () => {
    if (!activeWidgetSession) return;
    setVerifyingWidget(true);
    try {
      const res = await verifyPataPaymentOnServer(activeWidgetSession.reference);
      void loadRecords();
      if (!res.ok || !res.record) {
        setCheckoutBanner({
          tone: 'failed',
          title: 'Payment not confirmed yet',
          message:
            res.reason ||
            'The server could not confirm a completed payment yet. No product was delivered.',
          reference: activeWidgetSession.reference,
        });
        return;
      }

      const rec = res.record;
      if (rec.paymentStatus === 'succeeded') {
        const deliveryNote =
          rec.deliveryStatus === 'delivered'
            ? `${rec.productName} has been permanently unlocked on your account.`
            : rec.deliveryStatus === 'blocked_duplicate'
              ? `${rec.productName} is already active on your account (duplicate delivery blocked).`
              : 'Payment verified, but automatic database delivery is waiting for server-side writer configuration.';
        setCheckoutBanner({
          tone: rec.deliveryStatus === 'pending_server_writer' ? 'pending' : 'success',
          title:
            rec.deliveryStatus === 'pending_server_writer'
              ? 'Payment verified — awaiting delivery setup'
              : 'Payment successful',
          message: deliveryNote,
          reference: rec.reference,
        });
        setActiveWidgetSession(null);
        onNotify(deliveryNote);
      } else if (rec.paymentStatus === 'pending' || rec.paymentStatus === 'created') {
        setCheckoutBanner({
          tone: 'pending',
          title: 'Payment pending confirmation',
          message: `${rec.productName} has not been delivered yet. Complete checkout in the Pata widget or try verifying again shortly.`,
          reference: rec.reference,
        });
      } else if (rec.paymentStatus === 'cancelled') {
        setCheckoutBanner({
          tone: 'cancelled',
          title: 'Payment cancelled',
          message: 'The transaction was cancelled. No items were delivered.',
          reference: rec.reference,
        });
        setActiveWidgetSession(null);
      } else {
        setCheckoutBanner({
          tone: 'failed',
          title: 'Payment failed',
          message:
            rec.failureReason || 'The payment could not be completed. No items were delivered.',
          reference: rec.reference,
        });
      }
    } finally {
      setVerifyingWidget(false);
    }
  };

  if (!shopEnabled && !isAdminOwner && sectionTab === 'premium') {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 pb-24 pt-6 sm:px-6 md:pb-16 md:pt-8">
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#2D3B73] bg-[#0D1433]/90 p-1.5 w-fit">
          {([
            { id: 'event_shop', label: "New Year's Shop" },
            { id: 'wheel', label: "New Year's Wheel" },
            { id: 'premium', label: 'Premium Store' },
          ] as { id: ShopSectionTab; label: string }[]).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSectionTab(t.id)}
              className={`cursor-pointer whitespace-nowrap rounded-xl px-4 py-2 text-xs font-bold transition ${
                sectionTab === t.id
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026]'
                  : 'text-[#B8C4E8] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-10 text-center text-white shadow-xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-300">
            <Lock className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-4 text-2xl font-extrabold text-white">
            Premium Shop Temporarily Closed
          </h1>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#B8C4E8]">
            The owner has paused the Premium Store for maintenance. All items you already own remain active and safe in your account.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pb-24 pt-6 sm:px-6 md:pb-12 md:pt-8">
      {/* Shop Section Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Festival &amp; Official Store
          </p>
          <h1 className="font-display mt-1 text-3xl font-extrabold tracking-tight text-white">
            {sectionTab === 'event_shop'
              ? "New Year's Shop"
              : sectionTab === 'wheel'
                ? "New Year's Wheel"
                : 'Premium Store'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#2D3B73] bg-[#0A0F28]/90 p-1.5">
          {([
            { id: 'event_shop', label: "New Year's Shop" },
            { id: 'wheel', label: "New Year's Wheel" },
            { id: 'premium', label: 'Premium Store' },
          ] as { id: ShopSectionTab; label: string }[]).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSectionTab(t.id)}
              className={`cursor-pointer whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition sm:px-4 ${
                sectionTab === t.id
                  ? 'bg-gradient-to-r from-amber-400 to-yellow-400 text-[#0B1026] shadow-xs'
                  : 'text-[#B8C4E8] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {sectionTab === 'event_shop' && (
        <NewYearShopSection
          save={save}
          eventConfig={eventConfig}
          eventProgress={eventProgress}
          eventMultiplier={eventMultiplier}
          tempBoostMultiplier={tempBoostMultiplier}
          serverTimeOffsetMs={serverTimeOffsetMs}
          onBuyEventCoin={onBuyEventCoin}
          onEquipCoin={onEquipCoin}
          equippingCoinId={equippingCoinId}
        />
      )}

      {sectionTab === 'wheel' && (
        <NewYearWheelPanel
          mode="inline"
          userId={currentUserUid || ''}
          balance={save.balance}
          eventConfig={eventConfig}
          eventProgress={eventProgress}
          serverTimeOffsetMs={serverTimeOffsetMs}
          onSpinRequest={onSpinWheel}
          onEquipCoin={onEquipCoin}
          equippingCoinId={equippingCoinId}
        />
      )}

      {sectionTab === 'premium' && (
      <div>
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <p className="text-sm text-[#B8C4E8]">
          Permanent boosts and exclusive animated coins secured through verified {paymentStatus.provider} checkout.
        </p>

        <div className="inline-flex shrink-0 items-center gap-2 self-start rounded-xl border border-[#2D3B73] bg-[#0D1433] px-4 py-2 text-xs font-semibold text-white md:self-auto">
          <ShieldCheck className="h-4 w-4 text-sky-400" />
          <span>{paymentStatus.provider} · {paymentStatus.enabled ? 'Ready' : 'Checkout Disabled'}</span>
        </div>
      </div>

      {/* Payment Readiness Notice */}
      <div
        role="status"
        className={`mt-6 flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-start sm:justify-between ${
          paymentStatus.enabled
            ? 'border-emerald-400/35 bg-emerald-950/35'
            : 'border-amber-400/35 bg-[#121A40]/85'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
              paymentStatus.enabled
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-400/20 text-amber-300'
            }`}
          >
            {paymentStatus.enabled ? (
              <ShieldCheck className="h-4 w-4" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
          </div>
          <div>
            <p className="text-sm font-bold text-white">
              {paymentStatus.enabled
                ? `${paymentStatus.provider} is configured`
                : 'Live payments are currently disabled pending setup'}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-[#B8C4E8]">
              {paymentStatus.message} Card details are never stored here, and items are only unlocked after verified server-side confirmation.
            </p>
            {isAdminOwner &&
              !paymentStatus.enabled &&
              paymentStatus.missingEnvVars &&
              paymentStatus.missingEnvVars.length > 0 && (
                <div className="mt-2.5 rounded-xl border border-amber-400/30 bg-[#0A102B]/80 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                    Owner Setup — Official Widget & Required Server Env Vars
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#B8C4E8]">
                    Widget URL:{' '}
                    <span className="font-mono text-white">
                      {paymentStatus.widgetScriptUrl || 'https://pay.pata.co.bw/widget.js'}
                    </span>{' '}
                    (placeholder <span className="font-mono">"your-merchant-id"</span> is blocked).
                  </p>
                  <p className="mt-1 font-mono text-[11px] leading-relaxed text-[#B8C4E8]">
                    Missing: {paymentStatus.missingEnvVars.join(', ')}
                  </p>
                </div>
              )}
          </div>
        </div>
        {!shopEnabled && isAdminOwner && (
          <span className="shrink-0 rounded-xl border border-[#2D3B73] bg-[#0A102B] px-3 py-1.5 text-xs font-semibold text-amber-300">
            Owner Preview (Shop Hidden)
          </span>
        )}
      </div>

      {checkoutBanner && (() => {
        const toneClasses =
          checkoutBanner.tone === 'success'
            ? 'border-emerald-400/40 bg-emerald-950/45 text-emerald-100'
            : checkoutBanner.tone === 'pending'
              ? 'border-amber-400/40 bg-amber-950/45 text-amber-100'
              : checkoutBanner.tone === 'failed'
                ? 'border-rose-400/40 bg-rose-950/45 text-rose-100'
                : checkoutBanner.tone === 'cancelled'
                  ? 'border-[#2D3B73] bg-[#0D1433]/90 text-[#CBD5F5]'
                  : 'border-[#2D3B73] bg-[#0D1433]/90 text-white';
        const BannerIcon =
          checkoutBanner.tone === 'success'
            ? ShieldCheck
            : checkoutBanner.tone === 'pending'
              ? Clock
              : checkoutBanner.tone === 'failed'
                ? XCircle
                : AlertCircle;

        return (
          <div
            role="status"
            className={`mt-4 flex items-start justify-between gap-3 rounded-2xl border px-4 py-3 ${toneClasses}`}
          >
            <div className="flex items-start gap-2.5">
              <BannerIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="text-xs">
                <p className="font-bold">{checkoutBanner.title}</p>
                <p className="mt-0.5 leading-relaxed opacity-90">{checkoutBanner.message}</p>
                {checkoutBanner.reference && (
                  <p className="mt-1 font-mono text-[11px] opacity-80">
                    Ref: {checkoutBanner.reference}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setCheckoutBanner(null)}
              aria-label="Dismiss payment notice"
              className="rounded-lg p-1 opacity-70 hover:bg-black/5 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })()}

      {/* Product Cards */}
      <div className="mt-7 grid gap-6 lg:grid-cols-3">
        {PREMIUM_PRODUCTS.map((product) => {
          const owned = isOwned(product);
          const coin = product.coinId
            ? COINS.find((c) => c.id === product.coinId) ?? null
            : null;
          const equipped = Boolean(coin && save.equippedCoinId === coin.id);
          const isBusy = busyProductId === product.id;

          return (
            <article
              key={product.id}
              className={`flex flex-col justify-between overflow-hidden rounded-3xl border bg-[#0D1433]/92 shadow-lg transition hover:-translate-y-0.5 hover:shadow-amber-500/10 ${
                owned
                  ? 'border-emerald-400/50 ring-1 ring-emerald-400/20'
                  : product.id === 'owner_coin'
                    ? 'border-amber-400/65 ring-1 ring-amber-400/25'
                    : 'border-[#2D3B73]'
              }`}
            >
              {/* Visual Showcase Header */}
              <div
                className="relative flex flex-col items-center justify-center px-6 pb-6 pt-6"
                style={{ background: product.surfaceGradient }}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: product.accentColor }}
                  >
                    {product.badgeLabel}
                  </span>
                  <span className="font-mono text-sm font-extrabold tabular-nums text-[#1D222B]">
                    {product.priceLabel}
                  </span>
                </div>

                {coin ? (
                  <button
                    type="button"
                    onClick={() => setPreviewCoin(coin)}
                    className="mt-5 flex flex-col items-center rounded-2xl p-2 transition hover:scale-[1.03] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D99B1E]"
                  >
                    <div className="animate-coin-bob">
                      <CoinVisual coin={coin} size="lg" animated />
                    </div>
                    <span className="mt-3 text-xs font-semibold text-[#5C6470]">
                      Tap to preview animation
                    </span>
                  </button>
                ) : (
                  <div className="my-6 flex h-36 w-36 flex-col items-center justify-center rounded-full border-4 border-[#A7F3D0] bg-gradient-to-br from-[#059669] to-[#047857] text-white shadow-[0_14px_32px_-8px_rgba(4,120,87,0.45)]">
                    <Zap className="mb-1 h-7 w-7 text-[#FDE68A]" />
                    <span className="font-display text-4xl font-extrabold leading-none">
                      2×
                    </span>
                    <span className="mt-1 text-[11px] font-bold uppercase tracking-wider text-[#D1FAE5]">
                      Money
                    </span>
                  </div>
                )}
              </div>

              {/* Product Details */}
              <div className="flex flex-1 flex-col justify-between p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-2xl font-extrabold text-white">
                      {product.name}
                    </h2>
                    {owned && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-950/50 px-2.5 py-1 text-xs font-bold text-emerald-300">
                        <Check className="h-3.5 w-3.5" />
                        Owned
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-amber-300">
                    {product.effectLabel}
                  </p>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#B8C4E8]">
                    {product.description}
                  </p>

                  <ul className="mt-4 space-y-2 border-t border-[#233063] pt-4 text-xs text-[#E2E8F8]">
                    {product.highlights.map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-6">
                  {owned ? (
                    coin ? (
                      equipped ? (
                        <button
                          type="button"
                          disabled
                          className="w-full rounded-xl border border-amber-400/35 bg-amber-400/15 px-4 py-3 text-sm font-bold text-amber-300"
                        >
                          Currently Equipped
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(equippingCoinId)}
                          onClick={() => void onEquipCoin(coin.id)}
                          className={`w-full rounded-xl px-4 py-3 text-sm font-bold text-[#070B1E] transition ${
                            equippingCoinId === coin.id
                              ? 'cursor-wait bg-amber-300/75'
                              : equippingCoinId
                                ? 'cursor-not-allowed bg-amber-400/50 opacity-60'
                                : 'cursor-pointer bg-amber-400 hover:bg-amber-300'
                          }`}
                        >
                          {equippingCoinId === coin.id ? 'Equipping…' : `Equip ${coin.name}`}
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="w-full rounded-xl border border-emerald-400/35 bg-emerald-950/40 px-4 py-3 text-sm font-bold text-emerald-300"
                      >
                        Active Forever (2×)
                      </button>
                    )
                  ) : !paymentStatus.enabled ? (
                    <button
                      type="button"
                      disabled
                      title="Payments disabled until parent/guardian Pata Payments merchant setup is completed."
                      className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-[#2D3B73] bg-[#131C42] px-4 py-3 text-sm font-bold text-[#8E9DC8]"
                    >
                      <Lock className="h-4 w-4" />
                      <span>Payments Pending Setup</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCheckoutAttempt(product)}
                      className="w-full rounded-xl bg-amber-400 px-4 py-3 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:opacity-60"
                    >
                      {isBusy ? 'Preparing…' : `Buy for ${product.priceLabel}`}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Payment History (visible when signed in) */}
      {isSignedIn && (
        <section className="mt-8 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                Transaction Ledger
              </p>
              <h2 className="font-display mt-0.5 text-lg font-extrabold text-white">
                Payment History
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadRecords()}
              disabled={recordsLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D3B73] bg-[#141D46] px-3 py-1.5 text-xs font-semibold text-white transition hover:border-amber-400/50 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-amber-300 ${recordsLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {paymentRecords.length === 0 ? (
            <p className="mt-4 text-xs text-[#B8C4E8]">
              No payment transactions recorded yet. Verified Pata Payments orders and delivery statuses will appear here.
            </p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead>
                  <tr className="border-b border-[#233063] text-[11px] font-bold uppercase tracking-wider text-[#9FB0DC]">
                    <th className="py-2 pr-3">Reference</th>
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Delivery</th>
                    <th className="py-2 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2854]">
                  {paymentRecords.map((rec) => {
                    const statusStyle =
                      rec.paymentStatus === 'succeeded'
                        ? 'text-emerald-300'
                        : rec.paymentStatus === 'pending' || rec.paymentStatus === 'created'
                          ? 'text-amber-300'
                          : rec.paymentStatus === 'failed'
                            ? 'text-rose-300'
                            : 'text-[#B8C4E8]';
                    const deliveryLabel =
                      rec.deliveryStatus === 'delivered'
                        ? 'Delivered'
                        : rec.deliveryStatus === 'blocked_duplicate'
                          ? 'Already Owned'
                          : rec.deliveryStatus === 'pending_server_writer'
                            ? 'Awaiting Writer'
                            : 'Not Delivered';
                    return (
                      <tr key={rec.reference}>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#E2E8F8]">
                          {rec.reference}
                        </td>
                        <td className="py-2.5 pr-3 font-semibold text-white">
                          {rec.productName}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-white">
                          ${rec.amount.toFixed(2)} {rec.currency}
                        </td>
                        <td className={`py-2.5 pr-3 font-bold capitalize ${statusStyle}`}>
                          {rec.paymentStatus}
                        </td>
                        <td className="py-2.5 pr-3 text-[#B8C4E8]">{deliveryLabel}</td>
                        <td className="py-2.5 text-right text-[#B8C4E8]">
                          {new Date(rec.createdAtMs).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Security & Verification Footnote */}
      <section className="mt-8 grid gap-4 rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-6 sm:grid-cols-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Zero Card Storage
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#B8C4E8]">
            Click the Coin never collects, processes, or stores debit or credit card numbers. Checkout is delegated directly to {paymentStatus.provider}.
          </p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Server Verification
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#B8C4E8]">
            Every purchase is verified via signed HMAC-SHA256 webhook confirmation with replay protection to stop duplicate or fake orders.
          </p>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
            Adult-Managed Setup
          </p>
          <p className="mt-1 text-xs leading-relaxed text-[#B8C4E8]">
            Real-money checkout remains locked off until the parent or guardian finishes merchant approval and configures server credentials.
          </p>
        </div>
      </section>

      {/* Coin Animation Preview Modal */}
      {previewCoin && (() => {
        const owned = save.ownedCoinIds.includes(previewCoin.id);
        const equipped = save.equippedCoinId === previewCoin.id;
        const previewSave = { ...save, equippedCoinId: previewCoin.id };
        const estClick = getEffectiveClickValue(previewSave, eventMultiplier, tempBoostMultiplier);
        const estMps = getEffectiveMps(previewSave, eventMultiplier, tempBoostMultiplier);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/75 p-4 backdrop-blur-sm"
            role="dialog"
            aria-modal="true"
            aria-labelledby="premium-preview-title"
            onClick={() => setPreviewCoin(null)}
          >
            <div
              className="animate-modal-rise w-full max-w-md rounded-3xl border border-[#344482] bg-[#0D1433] p-7 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Premium Coin Preview
                  </p>
                  <h2
                    id="premium-preview-title"
                    className="font-display mt-1 text-2xl font-extrabold text-white"
                  >
                    {previewCoin.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewCoin(null)}
                  aria-label="Close coin preview"
                  className="rounded-lg p-1.5 text-[#B8C4E8] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="coin-stage-surface my-5 flex items-center justify-center rounded-2xl py-8">
                <div className="animate-coin-bob">
                  <CoinVisual coin={previewCoin} size="lg" animated />
                </div>
              </div>

              <p className="text-sm text-[#B8C4E8]">{previewCoin.description}</p>

              <div className="mt-4 grid grid-cols-3 gap-3 border-y border-[#233063] py-4 text-center">
                <div>
                  <p className="text-[11px] text-[#9FB0DC]">Multiplier</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-amber-300">
                    {previewCoin.multiplier.toLocaleString()}×
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#9FB0DC]">Est. Per Click</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-white">
                    {formatMoney(estClick)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#9FB0DC]">Est. Passive</p>
                  <p className="font-mono mt-0.5 text-sm font-bold tabular-nums text-white">
                    {formatRate(estMps)}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewCoin(null)}
                  className="flex-1 rounded-xl border border-[#2D3B73] px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
                >
                  Close
                </button>
                {owned && !equipped && (
                  <button
                    type="button"
                    disabled={Boolean(equippingCoinId)}
                    onClick={async () => {
                      const res = await onEquipCoin(previewCoin.id);
                      if (!res || res.ok) setPreviewCoin(null);
                    }}
                    className={`flex-1 rounded-xl px-4 py-2.5 text-sm font-bold text-[#070B1E] transition ${
                      equippingCoinId === previewCoin.id
                        ? 'cursor-wait bg-amber-300/75'
                        : equippingCoinId
                          ? 'cursor-not-allowed bg-amber-400/50 opacity-60'
                          : 'cursor-pointer bg-amber-400 hover:bg-amber-300'
                    }`}
                  >
                    {equippingCoinId === previewCoin.id ? 'Equipping…' : 'Equip Coin'}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {/* Official Pata Checkout Widget Modal */}
      {activeWidgetSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040714]/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pata-widget-modal-title"
          onClick={() => {
            if (!verifyingWidget) setActiveWidgetSession(null);
          }}
        >
          <div
            className="animate-modal-rise w-full max-w-md rounded-3xl border border-[#344482] bg-[#0D1433] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Pata Payments Checkout
                </p>
                <h2
                  id="pata-widget-modal-title"
                  className="font-display mt-1 text-2xl font-extrabold text-white"
                >
                  {activeWidgetSession.productName}
                </h2>
              </div>
              <button
                type="button"
                disabled={verifyingWidget}
                onClick={() => setActiveWidgetSession(null)}
                aria-label="Close checkout"
                className="rounded-lg p-1.5 text-[#B8C4E8] hover:bg-white/10 disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 rounded-2xl border border-[#233063] bg-[#0A102B] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#B8C4E8]">Locked Server Price</span>
                <span className="font-mono text-base font-extrabold tabular-nums text-white">
                  ${activeWidgetSession.amount.toFixed(2)} {activeWidgetSession.currency}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#1F2B5A] pt-2">
                <span className="font-semibold text-[#B8C4E8]">Payment Reference</span>
                <span className="font-mono text-[11px] font-bold text-amber-300">
                  {activeWidgetSession.reference}
                </span>
              </div>
            </div>

            <div className="mt-4">
              <PataCheckoutWidget
                merchantId={activeWidgetSession.merchantId}
                scriptUrl={activeWidgetSession.widgetScriptUrl}
              />
              <p className="mt-2 text-[11px] leading-relaxed text-[#B8C4E8]">
                Loaded using Pata&apos;s official widget snippet (<span className="font-mono">data-merchant</span> only; no undocumented widget options are assumed). Confirm the product and reference above before paying. Items unlock only after server-side verification.
              </p>
            </div>

            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                disabled={verifyingWidget}
                onClick={() => setActiveWidgetSession(null)}
                className="flex-1 rounded-xl border border-[#2D3B73] px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-50"
              >
                Close
              </button>
              <button
                type="button"
                disabled={verifyingWidget}
                onClick={() => void handleVerifyWidgetPayment()}
                className="flex-1 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-[#070B1E] transition hover:bg-amber-300 disabled:opacity-60"
              >
                {verifyingWidget ? 'Verifying…' : 'Verify Payment Status'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
      )}
    </div>
  );
}
