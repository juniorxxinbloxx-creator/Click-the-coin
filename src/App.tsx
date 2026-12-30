import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { AlertTriangle, Ban, Megaphone, Wrench, X } from 'lucide-react';
import { AchievementsView } from './components/AchievementsView';
import { AdminPanelView } from './components/AdminPanelView';
import { AuthGateView } from './components/AuthGateView';
import { CoinShopView } from './components/CoinShopView';
import { CreateAccountView } from './components/CreateAccountView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FestiveBackdrop } from './components/FestiveBackdrop';
import { GameStage } from './components/GameStage';
import { LeaderboardView } from './components/LeaderboardView';
import { OfflineEarningsModal, RebirthConfirmModal } from './components/Modals';
import { NewYearWheelPanel } from './components/NewYearWheelModal';
import { PremiumShopView, type ShopSectionTab } from './components/PremiumShopView';
import { ProfileView } from './components/ProfileView';
import { TopNav } from './components/TopNav';
import { soundEngine } from './game/audio';
import {
  ACHIEVEMENTS,
  COINS,
  createInitialSave,
  DAILY_REWARDS,
  DEFAULT_GAME_CONFIG,
  EVENT_COIN_IDS,
  getAchievementProgress,
  getBulkUpgradeCost,
  getCoinById,
  getEffectiveClickValue,
  getEffectiveMps,
  getMaxRebirthLevelForTime,
  getNextRebirthThreshold,
  getRebirthMultiplier,
  getScaledDailyReward,
  isMaxRebirthLevel,
  MAX_OFFLINE_SECONDS,
  MAX_REBIRTH_LEVEL,
  MIN_OFFLINE_SECONDS,
  PREMIUM_COIN_IDS,
} from './game/economy';
import {
  formatMoney,
  getPreviousUtcDateKey,
  getUtcDateKey,
} from './game/format';
import {
  DEFAULT_NEW_YEAR_EVENT_CONFIG,
  getActiveTempBoostMultiplier,
  isNewYearEventLive,
  isNewYearPart2Released,
  PART2_RELEASE_MS,
} from './game/newYearEvent';
import type {
  AchievementDefinition,
  AnnouncementRecord,
  BanRecord,
  CoinDefinition,
  GameConfig,
  LeaderboardEntry,
  NavTab,
  NewYearEventConfig,
  PaymentStatusResponse,
  PlayerEventProgress,
  PlayerSaveData,
  TempBoostMultiplier,
  UpgradeDefinition,
} from './game/types';
import {
  fetchActiveAnnouncements,
  fetchGameConfig,
  fetchMyBanStatus,
  fetchPaymentStatus,
  fetchServerAuthSession,
} from './lib/adminService';
import {
  markReturningDeviceHint,
  readReturningDeviceHint,
  resolveAuthRouteState,
  type AuthGateMode,
} from './lib/authGate';
import { isHostedInSubdirectory } from './lib/apiConfig';
import {
  backfillExistingAccountRecords,
  createRegisteredAccount,
  getTokenVerifiedStatus,
  identifyAuthenticatedAccount,
  linkPasswordToExistingAccount,
  validatePasswordStrength,
  type UserAccountRecord,
} from './lib/authService';
import {
  buildDefaultUsernameForAccount,
  checkLeaderboardOutOfSync,
  equipCoinOnServer,
  fetchGlobalLeaderboard,
  isReservedOwnerUsername,
  loadPlayerCloudSave,
  performRebirthOnServer,
  rankLeaderboardEntries,
  sanitizeSavePayload,
  saveProgressToServer,
  syncPlayerAndLeaderboard,
  updateUsernameAtomic,
  VERIFIED_OWNER_USERNAME,
} from './lib/cloudSync';
import {
  buyEventShopCoin,
  fetchEventStatus,
  generateEventTxId,
  loadMyEventProgress,
  recordEventClicks,
  spinNewYearWheel,
  type WheelSpinResponse,
} from './lib/eventService';
import {
  auth,
  createUserWithEmailAndPassword,
  getFriendlyErrorMessage,
  googleProvider,
  reportAuthDiagnosticToServer,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
} from './lib/firebase';

const LEGACY_SHARED_SAVE_KEY = 'click_the_coin_save_v1';
const LEGACY_GUEST_SAVE_KEY = 'click_the_coin_guest_v1';
const UID_CACHE_PREFIX = 'click_the_coin_uid_';
const LOCAL_MUTE_KEY = 'click_the_coin_muted_v1';
const SYNC_CHANNEL_NAME = 'click_the_coin_sync_v1';
const TAB_INSTANCE_ID =
  typeof globalThis.crypto?.randomUUID === 'function'
    ? globalThis.crypto.randomUUID()
    : `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

function getUidCacheKey(uid: string): string {
  return `${UID_CACHE_PREFIX}${uid}_v1`;
}

function purgeLegacyGuestStorage(): void {
  try {
    window.localStorage.removeItem(LEGACY_GUEST_SAVE_KEY);
    window.localStorage.removeItem(LEGACY_SHARED_SAVE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function readUidLocalCache(
  uid: string
): { save: PlayerSaveData; rawEquippedCoinId: string | null } | null {
  try {
    const raw = window.localStorage.getItem(getUidCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlayerSaveData>;
    if (!parsed || parsed.ownerId !== uid) {
      return null;
    }
    const rawEquippedCoinId =
      typeof parsed.equippedCoinId === 'string' && parsed.equippedCoinId.length > 0
        ? parsed.equippedCoinId
        : null;
    const fallback = createInitialSave(uid, String(parsed.username || `Player_${uid.slice(0, 6)}`));
    const sanitized = sanitizeSavePayload(
      {
        ...fallback,
        ...parsed,
        ownerId: uid,
        clickUpgradeLevels: parsed.clickUpgradeLevels || {},
        mpsUpgradeLevels: parsed.mpsUpgradeLevels || {},
        ownedCoinIds: Array.isArray(parsed.ownedCoinIds)
          ? parsed.ownedCoinIds
          : ['bronze_starter'],
        claimedAchievementIds: Array.isArray(parsed.claimedAchievementIds)
          ? parsed.claimedAchievementIds
          : [],
      },
      uid,
      false
    );
    return { save: sanitized, rawEquippedCoinId };
  } catch {
    return null;
  }
}

function writeLocalSaveForContext(save: PlayerSaveData | null, currentAuthUid: string | null) {
  try {
    if (!save || !currentAuthUid || save.ownerId !== currentAuthUid) {
      return;
    }
    window.localStorage.setItem(getUidCacheKey(currentAuthUid), JSON.stringify(save));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function clearUidLocalCache(uid: string) {
  try {
    window.localStorage.removeItem(getUidCacheKey(uid));
  } catch {
    // Ignore storage errors
  }
}

function clearAllUidLocalCaches() {
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(UID_CACHE_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

function replaceBrowserUrl(path: string, preserveSearch = false) {
  if (isHostedInSubdirectory()) {
    return;
  }
  try {
    const search = preserveSearch ? window.location.search : '';
    const target = `${path}${search}`;
    const current = `${window.location.pathname}${window.location.search}`;
    if (current !== target) {
      window.history.replaceState(null, '', target);
    }
  } catch {
    // Ignore history API errors in constrained contexts
  }
}

function ClickTheCoinApp() {
  const initialRouteResolution = useMemo(
    () =>
      resolveAuthRouteState(
        typeof window !== 'undefined' ? window.location.pathname : '/',
        readReturningDeviceHint()
      ),
    []
  );

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('payment') || params.has('ref')) {
        return 'shop';
      }
      const p = window.location.pathname.trim().toLowerCase().replace(/\/+$/, '') || '/';
      if (p === '/coins') return 'coins';
      if (p === '/shop') return 'shop';
      if (p === '/goals' || p === '/achievements') return 'achievements';
      if (p === '/ranks' || p === '/leaderboard') return 'leaderboard';
      if (p === '/profile') return 'profile';
    } catch {
      // Ignore URL parsing issues
    }
    return 'home';
  });
  const [save, setSave] = useState<PlayerSaveData | null>(null);
  const saveRef = useRef<PlayerSaveData | null>(save);
  saveRef.current = save;

  const [muted, setMuted] = useState<boolean>(() => {
    try {
      const m = window.localStorage.getItem(LOCAL_MUTE_KEY) === 'true';
      soundEngine.setMuted(m);
      return m;
    } catch {
      return false;
    }
  });

  // Auth & cloud sync state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const authReadyRef = useRef(false);
  authReadyRef.current = authReady;
  const activeUidRef = useRef<string | null>(null);
  const authSeqRef = useRef(0);
  const requestedAdminRouteRef = useRef(initialRouteResolution.requestedAdmin);
  const [authGateMode, setAuthGateMode] = useState<AuthGateMode>(initialRouteResolution.mode);
  const [authRedirectNotice, setAuthRedirectNotice] = useState<string | null>(
    initialRouteResolution.redirectNotice
  );
  const cloudLoadFailedRef = useRef(false);
  const [accountRecord, setAccountRecord] = useState<UserAccountRecord | null>(null);
  const [pendingSignup, setPendingSignup] = useState<{
    uid: string;
    email: string;
    emailVerified: boolean;
    hasPasswordProvider: boolean;
    isOwner: boolean;
  } | null>(null);
  const pendingSignupRef = useRef<{
    uid: string;
    email: string;
    emailVerified: boolean;
    hasPasswordProvider: boolean;
    isOwner: boolean;
  } | null>(null);
  pendingSignupRef.current = pendingSignup;
  const [authGateError, setAuthGateError] = useState<string | null>(null);
  const authGateErrorRef = useRef<string | null>(null);
  authGateErrorRef.current = authGateError;
  const [hasCloudDoc, setHasCloudDoc] = useState(false);
  const hasCloudDocRef = useRef(false);
  hasCloudDocRef.current = hasCloudDoc;
  const lastCloudSnapshotRef = useRef<PlayerSaveData | null>(null);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [lastSyncedAtMs, setLastSyncedAtMs] = useState<number | null>(null);
  const isDirtyForCloudRef = useRef(false);
  const saveVersionRef = useRef(0);
  const discreteVersionRef = useRef(0);
  const lastConfirmedSaveVersionRef = useRef(0);
  const lastConfirmedDiscreteVersionRef = useRef(0);
  const lastKeepaliveVersionRef = useRef(0);
  const activeDirtyTxRef = useRef<{ version: number; txId: string } | null>(null);
  const syncInFlightRef = useRef(false);
  const isSigningOutRef = useRef(false);
  const syncPromiseRef = useRef<Promise<{ ok: boolean; error?: string }> | null>(null);
  const pendingFollowUpSyncRef = useRef(false);
  const promptSaveTimerRef = useRef<number | null>(null);
  const retrySaveTimerRef = useRef<number | null>(null);
  const initSyncTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const idTokenRef = useRef<string | null>(null);
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  const lastSyncedLeaderboardMpsRef = useRef<number | null>(null);
  const lastSyncedEquippedCoinRef = useRef<string | null>(null);
  const equipInFlightRef = useRef(false);
  const [equippingCoinId, setEquippingCoinId] = useState<string | null>(null);
  const rebirthInFlightRef = useRef(false);
  const [rebirthing, setRebirthing] = useState(false);
  const [rebirthError, setRebirthError] = useState<string | null>(null);
  const prevTempBoostMultRef = useRef<TempBoostMultiplier>(1);
  const performCloudSyncRef = useRef<(force?: boolean) => Promise<{ ok: boolean; error?: string }>>(
    async () => ({ ok: true })
  );

  // Leaderboard state (single authoritative raw snapshot re-ranked atomically per category)
  const [rawLeaderboardEntries, setRawLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);
  const [leaderboardCategory, setLeaderboardCategory] = useState<
    'maxLifetimeEarnings' | 'moneyPerSecond' | 'rebirthCount'
  >('maxLifetimeEarnings');
  const [lastLeaderboardUpdatedMs, setLastLeaderboardUpdatedMs] = useState<number | null>(null);
  const leaderboardSeqRef = useRef(0);

  // Premium Shop, Admin, Config, Announcements & Ban state
  const [gameConfig, setGameConfig] = useState<GameConfig>(DEFAULT_GAME_CONFIG);
  const gameConfigRef = useRef<GameConfig>(gameConfig);
  gameConfigRef.current = gameConfig;
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [dismissedAnnIds, setDismissedAnnIds] = useState<string[]>([]);
  const [myBan, setMyBan] = useState<BanRecord | null>(null);
  const myBanRef = useRef<BanRecord | null>(null);
  myBanRef.current = myBan;
  const [isServerVerifiedAdmin, setIsServerVerifiedAdmin] = useState(false);
  const isServerVerifiedAdminRef = useRef(false);
  isServerVerifiedAdminRef.current = isServerVerifiedAdmin;
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatusResponse>({
    provider: 'Pata Payments',
    enabled: false,
    configured: false,
    mode: 'disabled',
    message:
      'Live payments are currently disabled pending parent/guardian merchant account approval and payment configuration.',
  });

  const activeEventMultiplier = gameConfig.eventActive ? gameConfig.eventMultiplier : 1;

  // New Year's Fireworks Festival state
  const [eventConfig, setEventConfig] = useState<NewYearEventConfig>(
    DEFAULT_NEW_YEAR_EVENT_CONFIG
  );
  const eventConfigRef = useRef<NewYearEventConfig>(eventConfig);
  eventConfigRef.current = eventConfig;
  const [eventProgress, setEventProgress] = useState<PlayerEventProgress | null>(null);
  const eventProgressRef = useRef<PlayerEventProgress | null>(eventProgress);
  eventProgressRef.current = eventProgress;
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const serverTimeOffsetRef = useRef(0);
  serverTimeOffsetRef.current = serverTimeOffsetMs;
  const [showWheelModal, setShowWheelModal] = useState(false);
  const [shopSectionTab, setShopSectionTab] = useState<ShopSectionTab>('event_shop');
  const [pendingLocalClicks, setPendingLocalClicks] = useState(0);
  const pendingClicksRef = useRef(0);
  const flushingClicksRef = useRef(false);
  const [boostTickMs, setBoostTickMs] = useState(() => Date.now());
  const [part2Released, setPart2Released] = useState(() => isNewYearPart2Released(Date.now()));
  const part2ReleasedRef = useRef(part2Released);
  part2ReleasedRef.current = part2Released;

  const activeTempBoostMult = getActiveTempBoostMultiplier(
    eventProgress,
    boostTickMs + serverTimeOffsetMs
  );
  const activeTempBoostMultRef = useRef<TempBoostMultiplier>(activeTempBoostMult);
  activeTempBoostMultRef.current = activeTempBoostMult;

  useEffect(() => {
    const exp = eventProgress?.activeBoostExpiresAtMs ?? 0;
    if (!exp || exp <= Date.now() + serverTimeOffsetMs) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setBoostTickMs(now);
      if (now + serverTimeOffsetRef.current >= exp) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [eventProgress?.activeBoostExpiresAtMs, serverTimeOffsetMs]);

  // Immediately resync player & leaderboard MPS whenever a temporary boost activates, upgrades, or expires
  useEffect(() => {
    const prev = prevTempBoostMultRef.current;
    prevTempBoostMultRef.current = activeTempBoostMult;
    if (
      prev !== activeTempBoostMult &&
      authReadyRef.current &&
      activeUidRef.current &&
      hasCloudDocRef.current &&
      saveRef.current &&
      !isSigningOutRef.current &&
      !rebirthInFlightRef.current
    ) {
      saveVersionRef.current += 1;
      discreteVersionRef.current += 1;
      isDirtyForCloudRef.current = true;
      void performCloudSyncRef.current(true);
    }
  }, [activeTempBoostMult]);

  // Modals & toast
  const [offlinePopup, setOfflinePopup] = useState<{
    earned: number;
    awayMs: number;
    mpsRate: number;
  } | null>(null);
  const [showRebirthModal, setShowRebirthModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const refreshPublicSystemState = useCallback(async () => {
    const [cfg, anns, pay, evStatus] = await Promise.all([
      fetchGameConfig(),
      fetchActiveAnnouncements(),
      fetchPaymentStatus(),
      fetchEventStatus(),
    ]);
    setGameConfig(cfg);
    setAnnouncements(anns);
    setPaymentStatus(pay);
    setEventConfig(evStatus.config);
    setServerTimeOffsetMs(evStatus.serverTimeMs - Date.now());
  }, []);

  useEffect(() => {
    void refreshPublicSystemState();
    const id = window.setInterval(() => {
      void fetchEventStatus().then((evStatus) => {
        setEventConfig(evStatus.config);
        setServerTimeOffsetMs(evStatus.serverTimeMs - Date.now());
      });
    }, 60_000);
    return () => window.clearInterval(id);
  }, [refreshPublicSystemState]);

  // Automatic precision unlock at December 31, 2026 00:00:00 Botswana Time (UTC+2) without page reload
  useEffect(() => {
    const syncReleaseNow = () => {
      const released = isNewYearPart2Released(Date.now() + serverTimeOffsetMs);
      if (released !== part2ReleasedRef.current) {
        part2ReleasedRef.current = released;
        setPart2Released(released);
        if (released) {
          soundEngine.playFireworkBurst();
          showToast("NEW UPDATE AVAILABLE! New Year's Part 2 is here!");
          void fetchEventStatus().then((evStatus) => {
            setEventConfig(evStatus.config);
            setServerTimeOffsetMs(evStatus.serverTimeMs - Date.now());
          });
        }
      }
      return released;
    };

    if (syncReleaseNow()) {
      return;
    }

    const remainingMs = Math.max(0, PART2_RELEASE_MS - (Date.now() + serverTimeOffsetMs));
    const timeoutId = window.setTimeout(
      () => {
        syncReleaseNow();
      },
      Math.min(2_147_483_000, remainingMs + 50)
    );
    const fallbackIntervalId = window.setInterval(() => {
      syncReleaseNow();
    }, 15_000);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(fallbackIntervalId);
    };
  }, [serverTimeOffsetMs, showToast]);

  useEffect(() => {
    if (authReady && authUser && !authUser.isAnonymous) {
      void refreshPublicSystemState();
    }
  }, [authReady, authUser, refreshPublicSystemState]);

  const broadcastProgressUpdate = useCallback(
    (uid: string, nextSave: PlayerSaveData | null, nextEvent: PlayerEventProgress | null) => {
      try {
        syncChannelRef.current?.postMessage({
          uid,
          tabId: TAB_INSTANCE_ID,
          save: nextSave,
          eventProgress: nextEvent,
          sentAtMs: Date.now(),
        });
      } catch {
        // Ignore BroadcastChannel errors in restricted contexts
      }
    },
    []
  );

  // Keep latest Firebase ID token cached synchronously for keepalive flushes on page unload
  useEffect(() => {
    const unsub = onIdTokenChanged(auth, (user) => {
      if (!user || user.isAnonymous) {
        idTokenRef.current = null;
        return;
      }
      void user
        .getIdToken()
        .then((tok) => {
          if (auth.currentUser?.uid === user.uid) {
            idTokenRef.current = tok;
          }
        })
        .catch(() => {});
    });
    return unsub;
  }, []);

  // Multi-tab coordinator so multiple open browser tabs converge cleanly without overwriting newer progress
  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
      return;
    }
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
    syncChannelRef.current = channel;
    channel.onmessage = (event: MessageEvent) => {
      const msg = event.data as {
        uid?: string;
        tabId?: string;
        save?: PlayerSaveData | null;
        eventProgress?: PlayerEventProgress | null;
      } | null;
      if (!msg || msg.tabId === TAB_INSTANCE_ID) return;
      const currentUid = activeUidRef.current;
      if (!currentUid || msg.uid !== currentUid || isSigningOutRef.current) return;

      if (msg.eventProgress && msg.eventProgress.userId === currentUid) {
        const incomingEv = msg.eventProgress;
        const curEv = eventProgressRef.current;
        if (!curEv || incomingEv.updatedAtMs >= curEv.updatedAtMs) {
          eventProgressRef.current = incomingEv;
          setEventProgress(incomingEv);
        }
      }

      if (msg.save && msg.save.ownerId === currentUid) {
        const incoming = msg.save;
        const local = saveRef.current;
        if (!local || local.ownerId !== currentUid) return;

        if (incoming.rebirthCount > local.rebirthCount) {
          const merged: PlayerSaveData = {
            ...incoming,
            lifetimeEarnings: Math.max(incoming.lifetimeEarnings, local.lifetimeEarnings),
            maxLifetimeEarnings: Math.max(
              incoming.maxLifetimeEarnings,
              local.maxLifetimeEarnings,
              incoming.lifetimeEarnings,
              local.lifetimeEarnings
            ),
            totalClicks: Math.max(incoming.totalClicks, local.totalClicks),
            claimedAchievementIds: Array.from(
              new Set([...local.claimedAchievementIds, ...incoming.claimedAchievementIds])
            ),
          };
          saveRef.current = merged;
          lastCloudSnapshotRef.current = merged;
          writeLocalSaveForContext(merged, currentUid);
          setSave(merged);
          isDirtyForCloudRef.current = false;
          setSyncStatus('saved');
          setLastSyncedAtMs(Date.now());
        } else if (
          incoming.rebirthCount === local.rebirthCount &&
          incoming.lastSavedAtMs > local.lastSavedAtMs + 250
        ) {
          const mergedCoins = Array.from(
            new Set([...local.ownedCoinIds, ...incoming.ownedCoinIds])
          ).slice(0, 30);
          const mergedClickMap = { ...local.clickUpgradeLevels };
          for (const [k, v] of Object.entries(incoming.clickUpgradeLevels)) {
            mergedClickMap[k] = Math.max(mergedClickMap[k] || 0, v);
          }
          const mergedMpsMap = { ...local.mpsUpgradeLevels };
          for (const [k, v] of Object.entries(incoming.mpsUpgradeLevels)) {
            mergedMpsMap[k] = Math.max(mergedMpsMap[k] || 0, v);
          }
          const merged: PlayerSaveData = {
            ...local,
            username: incoming.username,
            isVerifiedOwner: incoming.isVerifiedOwner,
            hasDoubleMoney: local.hasDoubleMoney || incoming.hasDoubleMoney,
            ownedCoinIds: mergedCoins,
            equippedCoinId: mergedCoins.includes(incoming.equippedCoinId)
              ? incoming.equippedCoinId
              : local.equippedCoinId,
            clickUpgradeLevels: mergedClickMap,
            mpsUpgradeLevels: mergedMpsMap,
            claimedAchievementIds: Array.from(
              new Set([...local.claimedAchievementIds, ...incoming.claimedAchievementIds])
            ),
            loginStreak: Math.max(local.loginStreak, incoming.loginStreak),
            lastDailyClaimDate:
              incoming.lastDailyClaimDate > local.lastDailyClaimDate
                ? incoming.lastDailyClaimDate
                : local.lastDailyClaimDate,
            lifetimeEarnings: Math.max(local.lifetimeEarnings, incoming.lifetimeEarnings),
            maxLifetimeEarnings: Math.max(
              local.maxLifetimeEarnings,
              incoming.maxLifetimeEarnings
            ),
            totalClicks: Math.max(local.totalClicks, incoming.totalClicks),
            balance: Math.max(local.balance, incoming.balance),
            runEarnings: Math.max(local.runEarnings, incoming.runEarnings),
          };
          saveRef.current = merged;
          lastCloudSnapshotRef.current = incoming;
          writeLocalSaveForContext(merged, currentUid);
          setSave(merged);
        }
      }
    };
    return () => {
      syncChannelRef.current = null;
      channel.close();
    };
  }, []);

  const flushEventClicks = useCallback(
    async (options?: { keepalive?: boolean }) => {
      if (flushingClicksRef.current) return;
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.isAnonymous || myBanRef.current) return;
      if (pendingClicksRef.current <= 0) return;

      const batchSize = Math.min(100, pendingClicksRef.current);
      pendingClicksRef.current -= batchSize;
      setPendingLocalClicks(pendingClicksRef.current);
      flushingClicksRef.current = true;
      const uid = currentUser.uid;
      try {
        const res = await recordEventClicks(batchSize, generateEventTxId('clk'), {
          keepalive: options?.keepalive,
          cachedToken: idTokenRef.current,
        });
        if (auth.currentUser?.uid !== uid) return;
        if (typeof res.serverTimeMs === 'number') {
          setServerTimeOffsetMs(res.serverTimeMs - Date.now());
        }
        if (res.ok && res.eventProgress) {
          eventProgressRef.current = res.eventProgress;
          setEventProgress(res.eventProgress);
          broadcastProgressUpdate(uid, null, res.eventProgress);
          if ((res.awardedFireworks ?? 0) > 0) {
            soundEngine.playFireworkBurst();
            showToast(`+${res.awardedFireworks} Fireworks earned! (250-click milestone)`);
          }
        } else if (!res.ok && !res.eventEnded) {
          // Restore pending clicks on transient network error so legitimate progress isn't lost
          pendingClicksRef.current += batchSize;
          setPendingLocalClicks(pendingClicksRef.current);
        }
      } finally {
        flushingClicksRef.current = false;
      }
    },
    [broadcastProgressUpdate, showToast]
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      if (pendingClicksRef.current > 0) {
        void flushEventClicks();
      }
    }, 5_000);
    return () => {
      window.clearInterval(id);
    };
  }, [flushEventClicks]);

  const applySaveUpdate = useCallback(
    (
      updater: (prev: PlayerSaveData) => PlayerSaveData,
      markDirty = true,
      isDiscreteAction = true
    ) => {
      const prev = saveRef.current;
      if (!prev || !activeUidRef.current || prev.ownerId !== activeUidRef.current) {
        return;
      }
      const next = updater(prev);
      if (next === prev) {
        return;
      }
      const safeBalance = Math.max(0, Math.round(next.balance * 10000) / 10000);
      const safeRun = Math.max(0, Math.round(next.runEarnings * 10000) / 10000);
      const safeLifetime = Math.max(
        Math.round(prev.lifetimeEarnings * 10000) / 10000,
        safeRun,
        Math.round(next.lifetimeEarnings * 10000) / 10000
      );
      const safeMaxLifetime = Math.max(
        Number(prev.maxLifetimeEarnings || 0),
        Number(next.maxLifetimeEarnings || 0),
        safeLifetime,
        safeBalance
      );
      const stamped: PlayerSaveData = {
        ...next,
        balance: safeBalance,
        runEarnings: safeRun,
        lifetimeEarnings: safeLifetime,
        maxLifetimeEarnings: safeMaxLifetime,
        lastSavedAtMs: Date.now(),
      };
      saveRef.current = stamped;
      if (markDirty) {
        saveVersionRef.current += 1;
        if (isDiscreteAction) {
          discreteVersionRef.current += 1;
        }
        isDirtyForCloudRef.current = true;
      }
      setSave(stamped);
    },
    []
  );

  // Persist localStorage & safely flush dirty cloud progress on background / page exit
  useEffect(() => {
    const interval = window.setInterval(() => {
      if (
        !authReadyRef.current ||
        !activeUidRef.current ||
        pendingSignupRef.current ||
        authGateErrorRef.current ||
        !saveRef.current
      ) {
        return;
      }
      writeLocalSaveForContext(saveRef.current, activeUidRef.current);
    }, 2000);

    const persistLocalNow = () => {
      if (
        !authReadyRef.current ||
        !activeUidRef.current ||
        pendingSignupRef.current ||
        authGateErrorRef.current ||
        !saveRef.current
      ) {
        return;
      }
      writeLocalSaveForContext(
        { ...saveRef.current, lastSavedAtMs: Date.now() },
        activeUidRef.current
      );
    };

    const dispatchKeepaliveSave = () => {
      const uid = activeUidRef.current;
      const currentSave = saveRef.current;
      if (
        !uid ||
        !currentSave ||
        currentSave.ownerId !== uid ||
        !authReadyRef.current ||
        pendingSignupRef.current ||
        authGateErrorRef.current ||
        myBanRef.current ||
        isSigningOutRef.current ||
        !hasCloudDocRef.current
      ) {
        return;
      }
      if (pendingClicksRef.current > 0) {
        void flushEventClicks({ keepalive: true });
      }
      if (!isDirtyForCloudRef.current || syncInFlightRef.current) {
        return;
      }
      const ver = saveVersionRef.current;
      if (ver <= lastKeepaliveVersionRef.current) {
        return;
      }
      lastKeepaliveVersionRef.current = ver;
      const txId =
        activeDirtyTxRef.current && activeDirtyTxRef.current.version === ver
          ? activeDirtyTxRef.current.txId
          : generateEventTxId('sav');
      activeDirtyTxRef.current = { version: ver, txId };
      void saveProgressToServer({
        saveTxId: txId,
        next: { ...currentSave, lastSavedAtMs: Date.now() },
        base: lastCloudSnapshotRef.current,
        cachedToken: idTokenRef.current,
        keepalive: true,
      });
    };

    const handleBeforeUnload = () => {
      persistLocalNow();
    };

    const handlePageHide = () => {
      persistLocalNow();
      dispatchKeepaliveSave();
    };

    const handleVisibilityChange = () => {
      persistLocalNow();
      if (document.visibilityState === 'hidden') {
        if (pendingClicksRef.current > 0) {
          void flushEventClicks();
        }
        if (isDirtyForCloudRef.current && !syncInFlightRef.current) {
          void performCloudSyncRef.current(false);
        }
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [flushEventClicks]);

  // Continuous Money Per Second generation loop (requires authenticated registered account)
  useEffect(() => {
    let lastTick = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const dt = Math.min(5, Math.max(0, (now - lastTick) / 1000));
      lastTick = now;
      if (
        !authReadyRef.current ||
        !activeUidRef.current ||
        pendingSignupRef.current ||
        authGateErrorRef.current ||
        isSigningOutRef.current ||
        rebirthInFlightRef.current
      ) {
        return;
      }
      const current = saveRef.current;
      const expectedOwner = activeUidRef.current;
      if (!current || current.ownerId !== expectedOwner) return;
      if (myBanRef.current) return;
      if (gameConfigRef.current.maintenanceMode && !isServerVerifiedAdminRef.current) return;
      const evMult = gameConfigRef.current.eventActive ? gameConfigRef.current.eventMultiplier : 1;
      const boostMult = getActiveTempBoostMultiplier(
        eventProgressRef.current,
        Date.now() + serverTimeOffsetRef.current
      );
      const mps = getEffectiveMps(current, evMult, boostMult);
      if (mps <= 0 || dt <= 0) return;

      const earned = mps * dt;
      applySaveUpdate(
        (prev) => {
          if (prev.ownerId !== expectedOwner) return prev;
          return {
            ...prev,
            balance: prev.balance + earned,
            runEarnings: prev.runEarnings + earned,
            lifetimeEarnings: prev.lifetimeEarnings + earned,
          };
        },
        true,
        false
      );
    }, 200);
    return () => window.clearInterval(timer);
  }, [applySaveUpdate]);

  const scheduleRetrySync = useCallback((uid: string) => {
    if (retrySaveTimerRef.current) {
      window.clearTimeout(retrySaveTimerRef.current);
      retrySaveTimerRef.current = null;
    }
    const attempt = Math.min(4, retryAttemptRef.current);
    retryAttemptRef.current = attempt + 1;
    const delayMs = Math.min(10_000, 1500 * Math.pow(2, attempt));
    retrySaveTimerRef.current = window.setTimeout(() => {
      retrySaveTimerRef.current = null;
      if (
        !isSigningOutRef.current &&
        !rebirthInFlightRef.current &&
        auth.currentUser?.uid === uid &&
        isDirtyForCloudRef.current &&
        !syncInFlightRef.current
      ) {
        void performCloudSyncRef.current(true);
      }
    }, delayMs);
  }, []);

  const performCloudSync = useCallback(
    async (force = false): Promise<{ ok: boolean; error?: string }> => {
      const currentUser = auth.currentUser;
      const currentSave = saveRef.current;
      if (
        !currentUser ||
        currentUser.isAnonymous ||
        !currentSave ||
        !authReadyRef.current ||
        pendingSignupRef.current ||
        authGateErrorRef.current ||
        myBanRef.current ||
        cloudLoadFailedRef.current
      ) {
        return { ok: true };
      }
      if (currentSave.ownerId !== currentUser.uid) {
        return { ok: false, error: 'Account identity mismatch.' };
      }
      if (syncInFlightRef.current && syncPromiseRef.current) {
        if (force || isDirtyForCloudRef.current) {
          pendingFollowUpSyncRef.current = true;
        }
        return syncPromiseRef.current;
      }
      if (!force && !isDirtyForCloudRef.current && hasCloudDocRef.current) {
        return { ok: true };
      }

      if (retrySaveTimerRef.current) {
        window.clearTimeout(retrySaveTimerRef.current);
        retrySaveTimerRef.current = null;
      }

      const syncUid = currentUser.uid;
      const syncStartVersion = saveVersionRef.current;
      const syncStartDiscreteVersion = discreteVersionRef.current;
      const usingExistingCloudDoc = hasCloudDocRef.current;
      syncInFlightRef.current = true;
      pendingFollowUpSyncRef.current = false;
      setSyncStatus('saving');
      setSyncMessage('');

      if (!activeDirtyTxRef.current || activeDirtyTxRef.current.version !== syncStartVersion) {
        activeDirtyTxRef.current = {
          version: syncStartVersion,
          txId: generateEventTxId('sav'),
        };
      }
      const saveTxId = activeDirtyTxRef.current.txId;
      const candidate = { ...currentSave, lastSavedAtMs: Date.now() };
      const evMult = gameConfigRef.current.eventActive ? gameConfigRef.current.eventMultiplier : 1;
      const boostMult = getActiveTempBoostMultiplier(
        eventProgressRef.current,
        Date.now() + serverTimeOffsetRef.current
      );

      const task = (async (): Promise<{ ok: boolean; error?: string }> => {
        try {
          let confirmedSaved: PlayerSaveData | null = null;
          let confirmedMps: number | null = null;
          let mergedFromServer = false;

          if (usingExistingCloudDoc) {
            const serverRes = await saveProgressToServer({
              saveTxId,
              next: candidate,
              base: lastCloudSnapshotRef.current,
              cachedToken: idTokenRef.current,
            });
            if (auth.currentUser?.uid !== syncUid) {
              return { ok: false, error: 'Session changed during save.' };
            }
            if (serverRes.ok && serverRes.saved) {
              confirmedSaved = serverRes.saved;
              confirmedMps =
                typeof serverRes.moneyPerSecond === 'number' &&
                Number.isFinite(serverRes.moneyPerSecond)
                  ? serverRes.moneyPerSecond
                  : null;
              mergedFromServer = serverRes.mergedFromServer === true;
            } else if (serverRes.code === 'not_initialized') {
              const fallbackRes = await syncPlayerAndLeaderboard({
                previous: null,
                next: candidate,
                isNewCloudDoc: true,
                isServerVerifiedOwner: isServerVerifiedAdminRef.current,
                eventMultiplier: evMult,
                tempBoostMultiplier: boostMult,
              });
              confirmedSaved = fallbackRes.saved;
            } else {
              throw new Error(serverRes.reason || 'Save failed — retrying...');
            }
          } else {
            const fallbackRes = await syncPlayerAndLeaderboard({
              previous: null,
              next: candidate,
              isNewCloudDoc: true,
              isServerVerifiedOwner: isServerVerifiedAdminRef.current,
              eventMultiplier: evMult,
              tempBoostMultiplier: boostMult,
            });
            confirmedSaved = fallbackRes.saved;
          }

          if (auth.currentUser?.uid !== syncUid || !confirmedSaved) {
            return { ok: false, error: 'Session changed during save.' };
          }

          retryAttemptRef.current = 0;
          lastCloudSnapshotRef.current = confirmedSaved;
          lastSyncedLeaderboardMpsRef.current =
            confirmedMps ?? getEffectiveMps(confirmedSaved, evMult, boostMult);
          lastSyncedEquippedCoinRef.current = confirmedSaved.equippedCoinId;
          lastConfirmedSaveVersionRef.current = Math.max(
            lastConfirmedSaveVersionRef.current,
            syncStartVersion
          );
          lastConfirmedDiscreteVersionRef.current = Math.max(
            lastConfirmedDiscreteVersionRef.current,
            syncStartDiscreteVersion
          );
          lastKeepaliveVersionRef.current = Math.max(
            lastKeepaliveVersionRef.current,
            syncStartVersion
          );
          hasCloudDocRef.current = true;
          setHasCloudDoc(true);

          const noNewerLocalMutation = saveVersionRef.current === syncStartVersion;
          const noNewerDiscreteMutation =
            discreteVersionRef.current === syncStartDiscreteVersion;

          if (noNewerLocalMutation) {
            isDirtyForCloudRef.current = false;
            activeDirtyTxRef.current = null;
          } else {
            isDirtyForCloudRef.current = true;
          }

          if (noNewerDiscreteMutation) {
            setSyncStatus('saved');
            setSyncMessage('');
          } else {
            setSyncStatus('saving');
            pendingFollowUpSyncRef.current = true;
          }
          setLastSyncedAtMs(Date.now());

          const currentInState = saveRef.current;
          if (currentInState && currentInState.ownerId === syncUid) {
            let nextSave = currentInState;
            let stateNeedsUpdate = false;

            if (mergedFromServer) {
              nextSave = {
                ...confirmedSaved,
                ownerId: confirmedSaved.ownerId,
                username: confirmedSaved.username,
                isVerifiedOwner: confirmedSaved.isVerifiedOwner,
              };
              stateNeedsUpdate = true;
            } else {
              const nextCoins = noNewerLocalMutation
                ? confirmedSaved.ownedCoinIds
                : Array.from(
                    new Set([...currentInState.ownedCoinIds, ...confirmedSaved.ownedCoinIds])
                  );
              const nextEquipped = noNewerLocalMutation
                ? confirmedSaved.equippedCoinId
                : currentInState.equippedCoinId;
              const nextMax = Math.max(
                Number(currentInState.maxLifetimeEarnings || 0),
                Number(confirmedSaved.maxLifetimeEarnings || 0)
              );

              const coinsChanged =
                nextCoins.length !== currentInState.ownedCoinIds.length ||
                nextCoins.some((id, idx) => id !== currentInState.ownedCoinIds[idx]);
              const metaChanged =
                currentInState.username !== confirmedSaved.username ||
                currentInState.isVerifiedOwner !== confirmedSaved.isVerifiedOwner ||
                currentInState.hasDoubleMoney !== confirmedSaved.hasDoubleMoney ||
                currentInState.equippedCoinId !== nextEquipped ||
                coinsChanged ||
                Math.abs(nextMax - Number(currentInState.maxLifetimeEarnings || 0)) > 0.0001;

              if (metaChanged) {
                nextSave = {
                  ...currentInState,
                  ownerId: confirmedSaved.ownerId,
                  username: confirmedSaved.username,
                  isVerifiedOwner: confirmedSaved.isVerifiedOwner,
                  hasDoubleMoney: confirmedSaved.hasDoubleMoney,
                  premiumPurchases: confirmedSaved.premiumPurchases,
                  ownedCoinIds: nextCoins,
                  equippedCoinId: nextEquipped,
                  maxLifetimeEarnings: nextMax,
                };
                stateNeedsUpdate = true;
              }
            }

            saveRef.current = nextSave;
            writeLocalSaveForContext(nextSave, syncUid);
            if (stateNeedsUpdate) {
              setSave(nextSave);
            }
            broadcastProgressUpdate(syncUid, confirmedSaved, null);
          }

          return { ok: true };
        } catch (err) {
          const msg = getFriendlyErrorMessage(err, 'Save failed — retrying...');
          if (auth.currentUser?.uid === syncUid) {
            isDirtyForCloudRef.current = true;
            setSyncStatus('error');
            setSyncMessage('Save failed — retrying...');
            if (!isSigningOutRef.current && !rebirthInFlightRef.current) {
              scheduleRetrySync(syncUid);
            }
          }
          return { ok: false, error: msg };
        } finally {
          syncInFlightRef.current = false;
          syncPromiseRef.current = null;
          if (
            pendingFollowUpSyncRef.current &&
            !isSigningOutRef.current &&
            !rebirthInFlightRef.current &&
            auth.currentUser?.uid === syncUid &&
            isDirtyForCloudRef.current
          ) {
            pendingFollowUpSyncRef.current = false;
            window.setTimeout(() => {
              if (!isSigningOutRef.current && !rebirthInFlightRef.current) {
                void performCloudSyncRef.current(true);
              }
            }, 60);
          }
        }
      })();

      syncPromiseRef.current = task;
      return task;
    },
    [broadcastProgressUpdate, scheduleRetrySync]
  );
  performCloudSyncRef.current = performCloudSync;

  const schedulePromptSave = useCallback((delayMs = 0) => {
    if (
      !auth.currentUser ||
      auth.currentUser.isAnonymous ||
      !authReadyRef.current ||
      rebirthInFlightRef.current ||
      isSigningOutRef.current
    ) {
      return;
    }
    if (promptSaveTimerRef.current) {
      window.clearTimeout(promptSaveTimerRef.current);
      promptSaveTimerRef.current = null;
    }
    if (delayMs <= 0) {
      void performCloudSyncRef.current(true);
      return;
    }
    promptSaveTimerRef.current = window.setTimeout(() => {
      promptSaveTimerRef.current = null;
      if (!rebirthInFlightRef.current && !isSigningOutRef.current) {
        void performCloudSyncRef.current(true);
      }
    }, delayMs);
  }, []);

  const flushCloudSync = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (promptSaveTimerRef.current) {
      window.clearTimeout(promptSaveTimerRef.current);
      promptSaveTimerRef.current = null;
    }
    if (retrySaveTimerRef.current) {
      window.clearTimeout(retrySaveTimerRef.current);
      retrySaveTimerRef.current = null;
    }
    if (!isDirtyForCloudRef.current && !syncInFlightRef.current && hasCloudDocRef.current) {
      return { ok: true };
    }
    let lastRes: { ok: boolean; error?: string } = { ok: false };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (syncPromiseRef.current) {
        await syncPromiseRef.current.catch((err) => ({
          ok: false,
          error: getFriendlyErrorMessage(err, 'Save failed — retrying...'),
        }));
      }
      if (!isDirtyForCloudRef.current && hasCloudDocRef.current) {
        return { ok: true };
      }
      lastRes = await performCloudSync(true);
      if (lastRes.ok) {
        if (
          !isDirtyForCloudRef.current ||
          discreteVersionRef.current <= lastConfirmedDiscreteVersionRef.current
        ) {
          return { ok: true };
        }
        await new Promise((r) => window.setTimeout(r, 80));
        continue;
      }
      if (attempt === 2) {
        return {
          ok: false,
          error:
            lastRes.error ||
            'Could not save your latest progress. Please check your connection and try again.',
        };
      }
      await new Promise((r) => window.setTimeout(r, 350));
    }
    if (lastRes.ok && discreteVersionRef.current <= lastConfirmedDiscreteVersionRef.current) {
      return { ok: true };
    }
    return {
      ok: false,
      error:
        lastRes.error ||
        'Could not finish saving your latest action. Please try again in a moment.',
    };
  }, [performCloudSync]);

  // Firebase Auth listener & strict UID + email-identified registered-only account loading
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const seq = ++authSeqRef.current;

      // Immediately clear previous account's privilege, signup, ban, and cache state before loading
      purgeLegacyGuestStorage();
      setMyBan(null);
      myBanRef.current = null;
      setIsServerVerifiedAdmin(false);
      isServerVerifiedAdminRef.current = false;
      setPendingSignup(null);
      pendingSignupRef.current = null;
      setAuthGateError(null);
      authGateErrorRef.current = null;
      setAccountRecord(null);
      setActiveTab((prev) => (prev === 'admin' ? 'home' : prev));
      setHasCloudDoc(false);
      lastCloudSnapshotRef.current = null;
      isDirtyForCloudRef.current = false;
      saveVersionRef.current = 0;
      discreteVersionRef.current = 0;
      lastConfirmedSaveVersionRef.current = 0;
      lastConfirmedDiscreteVersionRef.current = 0;
      activeDirtyTxRef.current = null;
      lastKeepaliveVersionRef.current = 0;
      retryAttemptRef.current = 0;
      if (promptSaveTimerRef.current) {
        window.clearTimeout(promptSaveTimerRef.current);
        promptSaveTimerRef.current = null;
      }
      if (retrySaveTimerRef.current) {
        window.clearTimeout(retrySaveTimerRef.current);
        retrySaveTimerRef.current = null;
      }
      if (initSyncTimerRef.current) {
        window.clearTimeout(initSyncTimerRef.current);
        initSyncTimerRef.current = null;
      }
      syncInFlightRef.current = false;
      cloudLoadFailedRef.current = false;
      setOfflinePopup(null);
      setRawLeaderboardEntries([]);
      setSyncStatus('idle');
      setSyncMessage('');
      setLastSyncedAtMs(null);
      setEventProgress(null);
      eventProgressRef.current = null;
      prevTempBoostMultRef.current = 1;
      lastSyncedLeaderboardMpsRef.current = null;
      lastSyncedEquippedCoinRef.current = null;
      pendingFollowUpSyncRef.current = false;
      pendingClicksRef.current = 0;
      setPendingLocalClicks(0);
      setShowWheelModal(false);

      if (!user) {
        activeUidRef.current = null;
        setAuthUser(null);
        saveRef.current = null;
        setSave(null);

        const route = resolveAuthRouteState(
          window.location.pathname,
          readReturningDeviceHint()
        );
        setAuthGateMode(route.mode);
        setAuthRedirectNotice(route.redirectNotice);
        replaceBrowserUrl(route.redirectPath, !route.requestedAdmin);

        authReadyRef.current = true;
        setAuthReady(true);
        return;
      }

      // Reject anonymous / guest Firebase sessions outright
      if (user.isAnonymous) {
        activeUidRef.current = null;
        setAuthUser(null);
        saveRef.current = null;
        setSave(null);
        setAuthGateMode('login');
        setAuthRedirectNotice(
          'Guest and anonymous access is disabled. Please log in or create a registered account.'
        );
        replaceBrowserUrl('/login', false);
        await signOut(auth).catch(() => {});
        authReadyRef.current = true;
        setAuthReady(true);
        return;
      }

      // Valid non-anonymous Firebase session: mark device as having seen a registered session
      markReturningDeviceHint();
      authReadyRef.current = false;
      setAuthReady(false);
      activeUidRef.current = user.uid;
      setAuthUser(user);
      saveRef.current = null;
      setSave(null);

      try {
        const [serverSession, banStatus] = await Promise.all([
          fetchServerAuthSession(),
          fetchMyBanStatus(user.uid),
        ]);

        if (authSeqRef.current !== seq || auth.currentUser?.uid !== user.uid) {
          return;
        }

        const serverIsOwner =
          serverSession.authenticated === true &&
          serverSession.uid === user.uid &&
          serverSession.isOwner === true;
        setIsServerVerifiedAdmin(serverIsOwner);
        isServerVerifiedAdminRef.current = serverIsOwner;
        if (!serverIsOwner) {
          setActiveTab((prev) => (prev === 'admin' ? 'home' : prev));
        }

        setMyBan(banStatus);
        myBanRef.current = banStatus;

        if (banStatus) {
          const cloud = await loadPlayerCloudSave(user.uid).catch(() => null);
          if (authSeqRef.current !== seq || auth.currentUser?.uid !== user.uid) return;
          const bannedSave: PlayerSaveData = cloud
            ? {
                ...cloud,
                ownerId: user.uid,
                isVerifiedOwner: serverIsOwner && cloud.isVerifiedOwner === true,
              }
            : createInitialSave(user.uid, buildDefaultUsernameForAccount(user, serverIsOwner));
          saveRef.current = bannedSave;
          setSave(bannedSave);
          authReadyRef.current = true;
          setAuthReady(true);
          return;
        }

        const actualEmailVerified = await getTokenVerifiedStatus(user);
        const identification = await identifyAuthenticatedAccount({
          uid: user.uid,
          email: user.email,
          emailVerified: actualEmailVerified,
          isServerVerifiedOwner: serverIsOwner,
        });

        if (authSeqRef.current !== seq || auth.currentUser?.uid !== user.uid) {
          return;
        }

        if (
          identification.status === 'missing_email' ||
          identification.status === 'email_conflict'
        ) {
          setAuthGateError(identification.reason);
          authGateErrorRef.current = identification.reason;
          authReadyRef.current = true;
          setAuthReady(true);
          return;
        }

        if (identification.status === 'needs_signup') {
          // Never auto-create an account or sign into another profile: route to dedicated Create Account page
          purgeLegacyGuestStorage();
          replaceBrowserUrl('/signup', false);
          const signupState = {
            uid: user.uid,
            email: identification.email,
            emailVerified: actualEmailVerified,
            hasPasswordProvider: user.providerData.some((p) => p.providerId === 'password'),
            isOwner: serverIsOwner,
          };
          pendingSignupRef.current = signupState;
          setPendingSignup(signupState);
          authReadyRef.current = true;
          setAuthReady(true);
          return;
        }

        // Existing registered account found: load ONLY this account's exact profile and progress
        const cloud = identification.save;
        setHasCloudDoc(true);
        lastCloudSnapshotRef.current = cloud;
        setAccountRecord(identification.account);

        const safeVerifiedFlag =
          serverIsOwner &&
          cloud.isVerifiedOwner === true &&
          cloud.username.toLowerCase() === VERIFIED_OWNER_USERNAME;
        const safeUsername =
          !serverIsOwner && isReservedOwnerUsername(cloud.username)
            ? buildDefaultUsernameForAccount(user, false)
            : cloud.username;

        // Recover only UID-matched unsynced local cache for this exact authenticated account
        const uidCacheResult = readUidLocalCache(user.uid);
        const uidCache = uidCacheResult?.save ?? null;
        const rawCachedEquippedCoinId = uidCacheResult?.rawEquippedCoinId ?? null;
        let resolvedSave: PlayerSaveData = {
          ...cloud,
          ownerId: user.uid,
          username: safeUsername,
          isVerifiedOwner: safeVerifiedFlag,
        };
        let recoveredFromUidCache = false;

        if (
          uidCache &&
          uidCache.ownerId === user.uid &&
          (uidCache.lifetimeEarnings > cloud.lifetimeEarnings ||
            uidCache.balance > cloud.balance ||
            (uidCache.maxLifetimeEarnings || 0) > (cloud.maxLifetimeEarnings || 0)) &&
          uidCache.rebirthCount >= cloud.rebirthCount
        ) {
          // Preserve ALL server-verified premium AND event coins (owner_coin, admin_coin, firework_coin, etc.)
          const preservedProtectedCoins = cloud.ownedCoinIds.filter(
            (id) => PREMIUM_COIN_IDS.has(id) || EVENT_COIN_IDS.has(id)
          );
          const mergedOwnedCoins = Array.from(
            new Set([...uidCache.ownedCoinIds, ...preservedProtectedCoins])
          ).slice(0, 30);
          // Match the pre-sanitized cached equippedCoinId against cloud-authorized mergedOwnedCoins so premium/event coins are NEVER wiped back to bronze_starter!
          const resolvedEquippedCoin =
            rawCachedEquippedCoinId && mergedOwnedCoins.includes(rawCachedEquippedCoinId)
              ? rawCachedEquippedCoinId
              : mergedOwnedCoins.includes(cloud.equippedCoinId)
                ? cloud.equippedCoinId
                : mergedOwnedCoins[0];
          resolvedSave = {
            ...uidCache,
            ownerId: user.uid,
            username: safeUsername,
            isVerifiedOwner: safeVerifiedFlag,
            hasDoubleMoney: cloud.hasDoubleMoney === true,
            premiumPurchases: cloud.premiumPurchases || [],
            ownedCoinIds: mergedOwnedCoins,
            equippedCoinId: resolvedEquippedCoin,
            maxLifetimeEarnings: Math.max(
              Number(uidCache.maxLifetimeEarnings || 0),
              Number(cloud.maxLifetimeEarnings || 0),
              uidCache.lifetimeEarnings,
              uidCache.balance
            ),
            createdAtMs: cloud.createdAtMs,
          };
          recoveredFromUidCache = true;
        } else {
          const mps = getEffectiveMps(resolvedSave);
          const awaySec = (Date.now() - resolvedSave.lastSavedAtMs) / 1000;
          if (mps > 0 && awaySec >= MIN_OFFLINE_SECONDS) {
            const capped = Math.min(awaySec, MAX_OFFLINE_SECONDS);
            const earned = Math.round(mps * capped * 100) / 100;
            if (earned >= 0.01) {
              setOfflinePopup({ earned, awayMs: capped * 1000, mpsRate: mps });
            }
          }
        }

        purgeLegacyGuestStorage();
        saveRef.current = resolvedSave;
        setSave(resolvedSave);
        writeLocalSaveForContext(resolvedSave, user.uid);

        // Await event progress BEFORE checking leaderboard sync so active 2x/4x boosts are never overwritten to 1x on refresh
        const evProg = await loadMyEventProgress(user.uid, resolvedSave.username).catch(() => null);
        if (authSeqRef.current !== seq || auth.currentUser?.uid !== user.uid) {
          return;
        }
        let reconciledEventCoins = false;
        if (evProg) {
          eventProgressRef.current = evProg;
          setEventProgress(evProg);
          const nowServer = Date.now() + serverTimeOffsetRef.current;
          prevTempBoostMultRef.current = getActiveTempBoostMultiplier(evProg, nowServer);
          setBoostTickMs(Date.now());

          // Reconcile any legitimately owned New Year's event coins (e.g. firework_coin from wheel) missing from players/{uid}.ownedCoinIds
          const missingEventCoins = evProg.ownedEventCoinIds.filter(
            (id) => EVENT_COIN_IDS.has(id) && !resolvedSave.ownedCoinIds.includes(id)
          );
          if (missingEventCoins.length > 0) {
            const healedOwnedCoins = Array.from(
              new Set([...resolvedSave.ownedCoinIds, ...missingEventCoins])
            ).slice(0, 30);
            resolvedSave = {
              ...resolvedSave,
              ownedCoinIds: healedOwnedCoins,
            };
            saveRef.current = resolvedSave;
            setSave(resolvedSave);
            writeLocalSaveForContext(resolvedSave, user.uid);
            reconciledEventCoins = true;
          }
        }

        if (requestedAdminRouteRef.current) {
          requestedAdminRouteRef.current = false;
          if (serverIsOwner) {
            setActiveTab('admin');
          } else {
            setActiveTab('home');
            replaceBrowserUrl('/', true);
          }
        } else {
          const curPath = window.location.pathname.trim().toLowerCase().replace(/\/+$/, '') || '/';
          if (
            curPath === '/login' ||
            curPath === '/signin' ||
            curPath === '/sign-in' ||
            curPath === '/signup' ||
            curPath === '/create-account' ||
            curPath === '/register' ||
            (!serverIsOwner && curPath === '/admin')
          ) {
            replaceBrowserUrl('/', true);
          }
        }

        if (identification.needsBackfill) {
          void backfillExistingAccountRecords({
            user,
            existingSave: resolvedSave,
            isServerVerifiedOwner: serverIsOwner,
          }).then((backfilled) => {
            if (backfilled && authSeqRef.current === seq && auth.currentUser?.uid === user.uid) {
              setAccountRecord(backfilled);
            }
          });
        }

        const needsOwnerUpgrade =
          serverIsOwner &&
          resolvedSave.username.toLowerCase() === VERIFIED_OWNER_USERNAME &&
          (!resolvedSave.isVerifiedOwner || resolvedSave.username !== VERIFIED_OWNER_USERNAME);

        const activeEvMult = gameConfigRef.current.eventActive
          ? gameConfigRef.current.eventMultiplier
          : 1;
        const boostMult = getActiveTempBoostMultiplier(
          eventProgressRef.current,
          Date.now() + serverTimeOffsetRef.current
        );
        const lbOutOfSync = await checkLeaderboardOutOfSync(resolvedSave, activeEvMult, boostMult);

        if (authSeqRef.current !== seq || auth.currentUser?.uid !== user.uid) {
          return;
        }

        const shouldImmediateSync =
          recoveredFromUidCache || needsOwnerUpgrade || lbOutOfSync || reconciledEventCoins;
        if (!lbOutOfSync) {
          lastSyncedLeaderboardMpsRef.current = getEffectiveMps(resolvedSave, activeEvMult, boostMult);
          lastSyncedEquippedCoinRef.current = resolvedSave.equippedCoinId;
        }
        isDirtyForCloudRef.current = shouldImmediateSync;
        if (shouldImmediateSync) {
          saveVersionRef.current += 1;
          discreteVersionRef.current += 1;
        }
        hasCloudDocRef.current = true;
        setLastSyncedAtMs(Date.now());
        setSyncStatus(shouldImmediateSync ? 'saving' : 'saved');
        authReadyRef.current = true;
        setAuthReady(true);

        if (shouldImmediateSync) {
          if (initSyncTimerRef.current) {
            window.clearTimeout(initSyncTimerRef.current);
          }
          initSyncTimerRef.current = window.setTimeout(() => {
            initSyncTimerRef.current = null;
            if (authSeqRef.current === seq && auth.currentUser?.uid === user.uid && !rebirthInFlightRef.current) {
              void performCloudSyncRef.current(true);
            }
          }, 150);
        }
      } catch (err) {
        if (authSeqRef.current !== seq) return;
        cloudLoadFailedRef.current = true;
        void reportAuthDiagnosticToServer({
          context: 'auth_state_load',
          summary: err instanceof Error ? err.message : 'Failed to load account save',
        });
        const msg = getFriendlyErrorMessage(
          err,
          'Unable to load your account right now. Please sign out and try again.'
        );
        setAuthGateError(msg);
        authGateErrorRef.current = msg;
        setSyncStatus('error');
        setSyncMessage(msg);
        authReadyRef.current = true;
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [showToast]);

  // Reliable automatic cloud autosave every 10 seconds when signed in.
  // Deliberately omits `save` from dependencies so clicks and MPS ticks NEVER reset the timer!
  const authUid = authUser && !authUser.isAnonymous ? authUser.uid : null;
  useEffect(() => {
    if (!authReady || !authUid || !hasCloudDoc) return;
    const timer = window.setInterval(() => {
      if (rebirthInFlightRef.current || isSigningOutRef.current) return;
      if (pendingClicksRef.current > 0) {
        void flushEventClicks();
      }
      if (isDirtyForCloudRef.current && !syncInFlightRef.current) {
        void performCloudSyncRef.current(false);
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [authReady, authUid, hasCloudDoc, flushEventClicks]);

  const leaderboardInFlightRef = useRef(false);

  const flushIfLocalMpsDrifted = useCallback(async () => {
    const currentUser = auth.currentUser;
    const currentSave = saveRef.current;
    if (!currentUser || currentUser.isAnonymous || !currentSave || !hasCloudDocRef.current) {
      return;
    }
    const evMult = gameConfigRef.current.eventActive ? gameConfigRef.current.eventMultiplier : 1;
    const boostMult = getActiveTempBoostMultiplier(
      eventProgressRef.current,
      Date.now() + serverTimeOffsetRef.current
    );
    const liveMps = getEffectiveMps(currentSave, evMult, boostMult);
    const mpsDrifted =
      lastSyncedLeaderboardMpsRef.current === null ||
      Math.abs(liveMps - lastSyncedLeaderboardMpsRef.current) > 0.01;
    const coinDrifted =
      lastSyncedEquippedCoinRef.current === null ||
      currentSave.equippedCoinId !== lastSyncedEquippedCoinRef.current;
    if (isDirtyForCloudRef.current || mpsDrifted || coinDrifted) {
      await performCloudSyncRef.current(true).catch(() => {});
    }
  }, []);

  const rankedLeaderboard = useMemo(
    () =>
      rankLeaderboardEntries(
        rawLeaderboardEntries,
        leaderboardCategory,
        authUser && !authUser.isAnonymous ? authUser.uid : undefined
      ),
    [rawLeaderboardEntries, leaderboardCategory, authUser]
  );

  const loadLeaderboard = useCallback(
    async (isBackground = false) => {
      if (isBackground && leaderboardInFlightRef.current) return;
      const reqSeq = ++leaderboardSeqRef.current;
      leaderboardInFlightRef.current = true;
      if (!isBackground) {
        setLeaderboardLoading(true);
      }
      try {
        await flushIfLocalMpsDrifted();
        if (leaderboardSeqRef.current !== reqSeq) return;
        const uid =
          auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : undefined;
        const res = await fetchGlobalLeaderboard(uid);
        if (leaderboardSeqRef.current !== reqSeq) return;
        setRawLeaderboardEntries(res.allEntries);
        setLastLeaderboardUpdatedMs(Date.now());
        setLeaderboardError(null);
      } catch (err) {
        if (leaderboardSeqRef.current !== reqSeq) return;
        setLeaderboardError(
          err instanceof Error ? err.message : 'Unable to fetch rankings right now.'
        );
      } finally {
        if (leaderboardSeqRef.current === reqSeq) {
          leaderboardInFlightRef.current = false;
          if (!isBackground) {
            setLeaderboardLoading(false);
          }
        }
      }
    },
    [flushIfLocalMpsDrifted]
  );

  // Automatic leaderboard refresh every 30 seconds when viewing leaderboard
  useEffect(() => {
    if (activeTab !== 'leaderboard' || !authReady) {
      return;
    }
    void loadLeaderboard(false);

    // Periodic 30-second background refresh interval
    const interval = window.setInterval(() => {
      void loadLeaderboard(true);
    }, 30_000);

    return () => {
      window.clearInterval(interval);
    };
  }, [activeTab, authReady, loadLeaderboard]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      try {
        window.localStorage.setItem(LOCAL_MUTE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleCoinClick = useCallback((): number => {
    if (myBanRef.current) return 0;
    const current = saveRef.current;
    if (!current) return 0;
    const evMult = gameConfigRef.current.eventActive ? gameConfigRef.current.eventMultiplier : 1;
    const nowServer = Date.now() + serverTimeOffsetRef.current;
    const boostMult = getActiveTempBoostMultiplier(eventProgressRef.current, nowServer);
    const gain = getEffectiveClickValue(current, evMult, boostMult);
    const coin = getCoinById(current.equippedCoinId);
    const pitchBoost = 1 + Math.min(0.45, Math.log10(Math.max(1, coin.multiplier)) * 0.14);
    soundEngine.playCoinTap(pitchBoost);

    applySaveUpdate((prev) => ({
      ...prev,
      balance: prev.balance + gain,
      runEarnings: prev.runEarnings + gain,
      lifetimeEarnings: prev.lifetimeEarnings + gain,
      totalClicks: prev.totalClicks + 1,
    }));

    if (
      auth.currentUser &&
      !auth.currentUser.isAnonymous &&
      isNewYearEventLive(eventConfigRef.current, nowServer)
    ) {
      pendingClicksRef.current += 1;
      setPendingLocalClicks(pendingClicksRef.current);
      if (pendingClicksRef.current >= 25) {
        void flushEventClicks();
      }
    }
    return gain;
  }, [applySaveUpdate, flushEventClicks]);

  const handleSpinWheel = useCallback(async (): Promise<WheelSpinResponse> => {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.isAnonymous) {
      return { ok: false, reason: 'Please sign in to spin the New Year’s Wheel.' };
    }
    if (pendingClicksRef.current > 0) {
      await flushEventClicks();
    }
    if (isDirtyForCloudRef.current) {
      await flushCloudSync();
    }
    const uid = currentUser.uid;
    const res = await spinNewYearWheel(generateEventTxId('spin'));
    if (auth.currentUser?.uid !== uid) {
      return { ok: false, reason: 'Account changed during spin.' };
    }
    if (typeof res.serverTimeMs === 'number') {
      setServerTimeOffsetMs(res.serverTimeMs - Date.now());
    }
    if (res.ok) {
      const nextServerOffset =
        typeof res.serverTimeMs === 'number'
          ? res.serverTimeMs - Date.now()
          : serverTimeOffsetRef.current;
      if (res.eventProgress) {
        eventProgressRef.current = res.eventProgress;
        setEventProgress(res.eventProgress);
        prevTempBoostMultRef.current = getActiveTempBoostMultiplier(
          res.eventProgress,
          Date.now() + nextServerOffset
        );
        setBoostTickMs(Date.now());
      }
      const prevSave = saveRef.current;
      if (prevSave && prevSave.ownerId === uid) {
        const nextBalance =
          typeof res.balance === 'number' ? Math.max(0, res.balance) : prevSave.balance;
        const nextRunEarnings =
          typeof res.runEarnings === 'number'
            ? Math.max(0, res.runEarnings)
            : Math.max(prevSave.runEarnings, prevSave.runEarnings + Math.max(0, nextBalance - prevSave.balance));
        const nextLifetimeEarnings =
          typeof res.lifetimeEarnings === 'number'
            ? Math.max(prevSave.lifetimeEarnings, nextRunEarnings, res.lifetimeEarnings)
            : Math.max(prevSave.lifetimeEarnings, nextRunEarnings, prevSave.lifetimeEarnings + Math.max(0, nextBalance - prevSave.balance));
        const nextMaxLifetime = Math.max(
          Number(prevSave.maxLifetimeEarnings || 0),
          typeof res.maxLifetimeEarnings === 'number' ? res.maxLifetimeEarnings : 0,
          nextLifetimeEarnings,
          nextBalance
        );
        const nextOwnedCoins = Array.isArray(res.ownedCoinIds)
          ? Array.from(new Set([...prevSave.ownedCoinIds, ...res.ownedCoinIds]))
          : prevSave.ownedCoinIds;
        const updated: PlayerSaveData = {
          ...prevSave,
          balance: nextBalance,
          runEarnings: nextRunEarnings,
          lifetimeEarnings: nextLifetimeEarnings,
          maxLifetimeEarnings: nextMaxLifetime,
          ownedCoinIds: nextOwnedCoins,
          lastSavedAtMs: Date.now(),
        };
        saveRef.current = updated;
        if (lastCloudSnapshotRef.current) {
          lastCloudSnapshotRef.current = {
            ...lastCloudSnapshotRef.current,
            balance: nextBalance,
            runEarnings: nextRunEarnings,
            lifetimeEarnings: nextLifetimeEarnings,
            maxLifetimeEarnings: nextMaxLifetime,
            ownedCoinIds: nextOwnedCoins,
          };
        }
        writeLocalSaveForContext(updated, uid);
        setSave(updated);
        broadcastProgressUpdate(uid, updated, res.eventProgress ?? eventProgressRef.current);
      }
      // Immediately sync updated balance, coinsOwned, and any newly won 2x/4x boost MPS to players & leaderboard
      saveVersionRef.current += 1;
      discreteVersionRef.current += 1;
      isDirtyForCloudRef.current = true;
      schedulePromptSave(0);
    }
    return res;
  }, [broadcastProgressUpdate, flushCloudSync, flushEventClicks, schedulePromptSave]);

  const handleBuyEventCoin = useCallback(
    async (coinId: string): Promise<{ ok: boolean; reason?: string }> => {
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.isAnonymous) {
        return { ok: false, reason: 'Please sign in to buy event coins.' };
      }
      if (pendingClicksRef.current > 0) {
        await flushEventClicks();
      }
      const uid = currentUser.uid;
      const res = await buyEventShopCoin(coinId, generateEventTxId('evbuy'));
      if (auth.currentUser?.uid !== uid) {
        return { ok: false, reason: 'Account changed during purchase.' };
      }
      if (typeof res.serverTimeMs === 'number') {
        setServerTimeOffsetMs(res.serverTimeMs - Date.now());
      }
      if (!res.ok) {
        showToast(res.reason || 'Could not complete event shop purchase.');
        return { ok: false, reason: res.reason };
      }
      if (res.eventProgress) {
        eventProgressRef.current = res.eventProgress;
        setEventProgress(res.eventProgress);
      }
      const prevSave = saveRef.current;
      if (prevSave && prevSave.ownerId === uid) {
        const nextOwnedCoins = Array.isArray(res.ownedCoinIds)
          ? Array.from(new Set([...prevSave.ownedCoinIds, ...res.ownedCoinIds]))
          : Array.from(new Set([...prevSave.ownedCoinIds, coinId]));
        const updated: PlayerSaveData = {
          ...prevSave,
          ownedCoinIds: nextOwnedCoins,
          equippedCoinId: nextOwnedCoins.includes(coinId) ? coinId : prevSave.equippedCoinId,
          lastSavedAtMs: Date.now(),
        };
        saveRef.current = updated;
        if (lastCloudSnapshotRef.current) {
          lastCloudSnapshotRef.current = {
            ...lastCloudSnapshotRef.current,
            ownedCoinIds: nextOwnedCoins,
          };
        }
        writeLocalSaveForContext(updated, uid);
        setSave(updated);
        broadcastProgressUpdate(uid, updated, res.eventProgress ?? eventProgressRef.current);
      }
      saveVersionRef.current += 1;
      discreteVersionRef.current += 1;
      isDirtyForCloudRef.current = true;
      soundEngine.playUnlock();
      const coin = getCoinById(coinId);
      showToast(`Unlocked & equipped ${coin.name}!`);
      schedulePromptSave(0);
      return { ok: true };
    },
    [broadcastProgressUpdate, flushEventClicks, schedulePromptSave, showToast]
  );

  const handleBuyUpgrade = useCallback(
    (upgrade: UpgradeDefinition) => {
      const current = saveRef.current;
      if (!current) return;
      const levels =
        upgrade.kind === 'click'
          ? current.clickUpgradeLevels
          : current.mpsUpgradeLevels;
      const curLevel = levels[upgrade.id] || 0;
      if (curLevel >= upgrade.maxLevel) return;

      const cost = getBulkUpgradeCost(upgrade, curLevel, 1);
      if (current.balance < cost) {
        soundEngine.playError();
        showToast('Not enough balance for that upgrade.');
        return;
      }

      soundEngine.playPurchase();
      applySaveUpdate((prev) => {
        const nextMap = {
          ...(upgrade.kind === 'click'
            ? prev.clickUpgradeLevels
            : prev.mpsUpgradeLevels),
        };
        const latestLevel = nextMap[upgrade.id] || 0;
        if (latestLevel >= upgrade.maxLevel) return prev;
        const latestCost = getBulkUpgradeCost(upgrade, latestLevel, 1);
        if (prev.balance < latestCost) return prev;
        nextMap[upgrade.id] = latestLevel + 1;

        return {
          ...prev,
          balance: Math.max(0, prev.balance - latestCost),
          clickUpgradeLevels:
            upgrade.kind === 'click' ? nextMap : prev.clickUpgradeLevels,
          mpsUpgradeLevels:
            upgrade.kind === 'mps' ? nextMap : prev.mpsUpgradeLevels,
        };
      });
      showToast(`Upgraded ${upgrade.name} (Lv. ${curLevel + 1})`);
      schedulePromptSave(150);
    },
    [applySaveUpdate, schedulePromptSave, showToast]
  );

  const handleBuyCoin = useCallback(
    (coin: CoinDefinition) => {
      const current = saveRef.current;
      if (!current) return;
      if (current.ownedCoinIds.includes(coin.id)) return;
      if (current.balance < coin.price) {
        soundEngine.playError();
        showToast(`Need ${formatMoney(coin.price - current.balance)} more.`);
        return;
      }

      soundEngine.playUnlock();
      applySaveUpdate((prev) => {
        if (prev.ownedCoinIds.includes(coin.id) || prev.balance < coin.price) return prev;
        return {
          ...prev,
          balance: Math.max(0, prev.balance - coin.price),
          ownedCoinIds: [...prev.ownedCoinIds, coin.id],
          equippedCoinId: coin.id,
        };
      });
      showToast(`Unlocked & equipped ${coin.name}!`);
      schedulePromptSave(0);
    },
    [applySaveUpdate, schedulePromptSave, showToast]
  );

  const handleEquipCoin = useCallback(
    async (coinId: string): Promise<{ ok: boolean; reason?: string }> => {
      const current = saveRef.current;
      const coinDef = COINS.find((c) => c.id === coinId);
      if (!coinDef) {
        soundEngine.playError();
        const reason = 'That coin could not be found.';
        showToast(reason);
        return { ok: false, reason };
      }
      if (
        coinDef.part2Only &&
        !isNewYearPart2Released(Date.now() + serverTimeOffsetRef.current)
      ) {
        soundEngine.playError();
        const reason = `${coinDef.name} unlocks with New Year's Part 2 on Dec 31, 2026.`;
        showToast(reason);
        return { ok: false, reason };
      }
      if (!current) {
        soundEngine.playError();
        const reason = 'Your account is still loading. Please try again in a moment.';
        showToast(reason);
        return { ok: false, reason };
      }
      const ownedInSave = current.ownedCoinIds.includes(coinId);
      const ownedInEvent = Boolean(
        eventProgressRef.current?.ownedEventCoinIds.includes(coinId)
      );
      if (!ownedInSave && !ownedInEvent) {
        soundEngine.playError();
        const reason = `You don't own ${coinDef.name} yet.`;
        showToast(reason);
        return { ok: false, reason };
      }
      if (current.equippedCoinId === coinId && lastSyncedEquippedCoinRef.current === coinId) {
        return { ok: true };
      }
      if (equipInFlightRef.current) {
        return { ok: false, reason: 'Please wait for the current coin swap to finish.' };
      }
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.isAnonymous) {
        soundEngine.playError();
        const reason = 'Please sign in to equip coins.';
        showToast(reason);
        return { ok: false, reason };
      }

      const uid = currentUser.uid;
      equipInFlightRef.current = true;
      setEquippingCoinId(coinId);

      try {
        // Wait for any active background cloud write to avoid updateTime contention
        if (syncInFlightRef.current && syncPromiseRef.current) {
          await syncPromiseRef.current.catch(() => undefined);
        }
        if (auth.currentUser?.uid !== uid) {
          return { ok: false, reason: 'Account changed during equip.' };
        }

        let res = await equipCoinOnServer(coinId);
        if (!res.ok && res.code === 'conflict') {
          await new Promise((resolve) => window.setTimeout(resolve, 140));
          if (auth.currentUser?.uid !== uid) {
            return { ok: false, reason: 'Account changed during equip.' };
          }
          res = await equipCoinOnServer(coinId);
        }

        if (auth.currentUser?.uid !== uid) {
          return { ok: false, reason: 'Account changed during equip.' };
        }

        if (!res.ok) {
          soundEngine.playError();
          const reason = res.reason || `Failed to equip ${coinDef.name}. Please try again.`;
          showToast(reason);
          return { ok: false, reason };
        }

        const confirmedCoinId = res.equippedCoinId || coinId;
        const confirmedOwnedCoins = Array.isArray(res.ownedCoinIds)
          ? Array.from(new Set(res.ownedCoinIds))
          : Array.from(new Set([...(saveRef.current?.ownedCoinIds || []), confirmedCoinId]));

        soundEngine.playCoinTap(1.15);
        setSave((prev) => {
          if (!prev || prev.ownerId !== uid) return prev;
          const nextSave: PlayerSaveData = {
            ...prev,
            ownedCoinIds: Array.from(new Set([...prev.ownedCoinIds, ...confirmedOwnedCoins])),
            equippedCoinId: confirmedCoinId,
            lastSavedAtMs: Date.now(),
          };
          saveRef.current = nextSave;
          writeLocalSaveForContext(nextSave, uid);
          return nextSave;
        });

        if (lastCloudSnapshotRef.current && lastCloudSnapshotRef.current.ownerId === uid) {
          lastCloudSnapshotRef.current = {
            ...lastCloudSnapshotRef.current,
            ownedCoinIds: Array.from(
              new Set([...lastCloudSnapshotRef.current.ownedCoinIds, ...confirmedOwnedCoins])
            ),
            equippedCoinId: confirmedCoinId,
          };
        }
        lastSyncedEquippedCoinRef.current = confirmedCoinId;
        if (typeof res.moneyPerSecond === 'number' && Number.isFinite(res.moneyPerSecond)) {
          lastSyncedLeaderboardMpsRef.current = res.moneyPerSecond;
        }
        setLastSyncedAtMs(Date.now());
        if (!isDirtyForCloudRef.current) {
          setSyncStatus('saved');
        }
        if (saveRef.current && saveRef.current.ownerId === uid) {
          broadcastProgressUpdate(uid, saveRef.current, null);
        }
        showToast(`Equipped ${coinDef.name} (${coinDef.multiplier.toLocaleString()}×)!`);
        return { ok: true };
      } finally {
        equipInFlightRef.current = false;
        setEquippingCoinId(null);
      }
    },
    [broadcastProgressUpdate, showToast]
  );

  const canClaimDaily = useMemo(() => {
    if (!save) return false;
    const today = getUtcDateKey();
    return save.lastDailyClaimDate !== today;
  }, [save]);

  const handleClaimDaily = useCallback(() => {
    if (!gameConfigRef.current.dailyRewardsEnabled) {
      showToast('Daily rewards are temporarily paused.');
      return;
    }
    const current = saveRef.current;
    if (!current) return;
    const today = getUtcDateKey();
    const yesterday = getPreviousUtcDateKey();
    if (current.lastDailyClaimDate === today) return;

    const prevStreak = current.loginStreak;
    const nextStreak =
      current.lastDailyClaimDate === yesterday ? prevStreak + 1 : 1;
    const rewardIndex = (nextStreak - 1) % DAILY_REWARDS.length;
    const rewardAmount = getScaledDailyReward(
      rewardIndex,
      current.rebirthCount,
      gameConfigRef.current.dailyRewardMultiplier
    );

    soundEngine.playUnlock();
    applySaveUpdate((prev) => ({
      ...prev,
      balance: prev.balance + rewardAmount,
      runEarnings: prev.runEarnings + rewardAmount,
      lifetimeEarnings: prev.lifetimeEarnings + rewardAmount,
      loginStreak: nextStreak,
      lastDailyClaimDate: today,
    }));
    showToast(`Daily reward claimed: +${formatMoney(rewardAmount)}!`);
    schedulePromptSave(0);
  }, [applySaveUpdate, schedulePromptSave, showToast]);

  const handleClaimAchievement = useCallback(
    (achievement: AchievementDefinition) => {
      const current = saveRef.current;
      if (!current || current.claimedAchievementIds.includes(achievement.id)) return;
      const progress = getAchievementProgress(achievement, current);
      if (progress < achievement.targetValue) return;

      soundEngine.playUnlock();
      applySaveUpdate((prev) => {
        if (prev.claimedAchievementIds.includes(achievement.id)) return prev;
        return {
          ...prev,
          balance: prev.balance + achievement.rewardCash,
          runEarnings: prev.runEarnings + achievement.rewardCash,
          lifetimeEarnings: prev.lifetimeEarnings + achievement.rewardCash,
          claimedAchievementIds: [...prev.claimedAchievementIds, achievement.id],
        };
      });
      showToast(`Claimed "${achievement.title}": +${formatMoney(achievement.rewardCash)}`);
      schedulePromptSave(0);
    },
    [applySaveUpdate, schedulePromptSave, showToast]
  );

  const handleConfirmRebirth = useCallback(async () => {
    if (rebirthInFlightRef.current) return;
    const current = saveRef.current;
    const currentUser = auth.currentUser;
    if (!current || !currentUser || currentUser.isAnonymous) {
      setRebirthError('Please sign in to rebirth.');
      return;
    }
    const effectiveMaxRebirthLevel = getMaxRebirthLevelForTime(
      isNewYearPart2Released(Date.now() + serverTimeOffsetRef.current)
    );
    if (isMaxRebirthLevel(current.rebirthCount, effectiveMaxRebirthLevel)) {
      setRebirthError(
        effectiveMaxRebirthLevel < MAX_REBIRTH_LEVEL
          ? 'Rebirths 11–15 unlock Dec 31, 2026 at 00:00 Botswana Time!'
          : `MAX REBIRTH (Level ${MAX_REBIRTH_LEVEL}) reached. More rebirths coming soon!`
      );
      return;
    }
    const threshold = getNextRebirthThreshold(current.rebirthCount, effectiveMaxRebirthLevel);
    if (current.balance < threshold) {
      const missing = Math.max(0, threshold - current.balance);
      setRebirthError(`You need ${formatMoney(missing)} more to rebirth.`);
      return;
    }

    const uid = currentUser.uid;
    const expectedRebirthCount = current.rebirthCount;
    rebirthInFlightRef.current = true;
    setRebirthing(true);
    setRebirthError(null);
    if (promptSaveTimerRef.current) {
      window.clearTimeout(promptSaveTimerRef.current);
      promptSaveTimerRef.current = null;
    }
    if (retrySaveTimerRef.current) {
      window.clearTimeout(retrySaveTimerRef.current);
      retrySaveTimerRef.current = null;
    }

    try {
      // Flush any unsaved local earnings so the server sees the player's latest balance before validating rebirth
      if (isDirtyForCloudRef.current || syncInFlightRef.current || !hasCloudDocRef.current) {
        const flushResult = await flushCloudSync();
        if (!flushResult.ok) {
          soundEngine.playError();
          const reason =
            flushResult.error ||
            'Could not save your latest progress before rebirthing. Please try again.';
          setRebirthError(reason);
          showToast(reason);
          return;
        }
      }

      if (auth.currentUser?.uid !== uid) {
        return;
      }

      let res = await performRebirthOnServer(expectedRebirthCount);
      if (!res.ok && res.code === 'conflict') {
        await new Promise((resolve) => window.setTimeout(resolve, 180));
        if (auth.currentUser?.uid !== uid) {
          return;
        }
        res = await performRebirthOnServer(expectedRebirthCount);
      }
      if (auth.currentUser?.uid !== uid) {
        return;
      }

      if (!res.ok) {
        soundEngine.playError();
        const reason = res.reason || 'Rebirth could not be completed. No progress was lost.';
        setRebirthError(reason);
        showToast(reason);
        return;
      }

      const confirmedRebirthCount =
        typeof res.rebirthCount === 'number' && Number.isFinite(res.rebirthCount)
          ? res.rebirthCount
          : Math.min(effectiveMaxRebirthLevel, expectedRebirthCount + 1);
      const confirmedMultiplier =
        typeof res.rebirthMultiplier === 'number' && Number.isFinite(res.rebirthMultiplier)
          ? res.rebirthMultiplier
          : getRebirthMultiplier(confirmedRebirthCount);
      const savedAt = Date.now();

      soundEngine.playUnlock();
      setSave((prev) => {
        if (!prev || prev.ownerId !== uid) return prev;
        const nextSave: PlayerSaveData = {
          ...prev,
          balance: 0,
          runEarnings: 0,
          clickUpgradeLevels: {},
          mpsUpgradeLevels: {},
          rebirthCount: confirmedRebirthCount,
          maxLifetimeEarnings: Math.max(
            Number(prev.maxLifetimeEarnings || 0),
            Number(res.maxLifetimeEarnings || 0),
            prev.lifetimeEarnings
          ),
          lastSavedAtMs: savedAt,
        };
        saveRef.current = nextSave;
        writeLocalSaveForContext(nextSave, uid);
        lastCloudSnapshotRef.current = nextSave;
        return nextSave;
      });

      saveVersionRef.current += 1;
      discreteVersionRef.current += 1;
      lastConfirmedSaveVersionRef.current = saveVersionRef.current;
      lastConfirmedDiscreteVersionRef.current = discreteVersionRef.current;
      isDirtyForCloudRef.current = false;
      activeDirtyTxRef.current = null;
      pendingFollowUpSyncRef.current = false;
      lastKeepaliveVersionRef.current = saveVersionRef.current;
      retryAttemptRef.current = 0;
      if (retrySaveTimerRef.current) {
        window.clearTimeout(retrySaveTimerRef.current);
        retrySaveTimerRef.current = null;
      }
      lastSyncedLeaderboardMpsRef.current = 0;
      setSyncStatus('saved');
      setSyncMessage('');
      setLastSyncedAtMs(savedAt);
      setShowRebirthModal(false);
      setRebirthError(null);
      if (saveRef.current && saveRef.current.ownerId === uid) {
        broadcastProgressUpdate(uid, saveRef.current, null);
      }
      showToast(
        confirmedRebirthCount >= MAX_REBIRTH_LEVEL
          ? `MAX REBIRTH reached! Permanent x${confirmedMultiplier} Everything boost active.`
          : `Rebirth #${confirmedRebirthCount} complete! Permanent x${confirmedMultiplier} Everything boost active.`
      );
    } finally {
      rebirthInFlightRef.current = false;
      setRebirthing(false);
    }
  }, [broadcastProgressUpdate, flushCloudSync, showToast]);

  const handleClaimOffline = useCallback(() => {
    if (!offlinePopup) return;
    const earned = offlinePopup.earned;
    soundEngine.playUnlock();
    applySaveUpdate((prev) => ({
      ...prev,
      balance: prev.balance + earned,
      runEarnings: prev.runEarnings + earned,
      lifetimeEarnings: prev.lifetimeEarnings + earned,
    }));
    setOfflinePopup(null);
    showToast(`Claimed ${formatMoney(earned)} offline earnings!`);
    schedulePromptSave(0);
  }, [offlinePopup, applySaveUpdate, schedulePromptSave, showToast]);

  const handleSignOut = useCallback(async () => {
    const exitingUser = auth.currentUser;
    const exitingSave = saveRef.current;
    isSigningOutRef.current = true;
    try {
      if (pendingClicksRef.current > 0) {
        await flushEventClicks();
      }
      if (
        exitingUser &&
        !exitingUser.isAnonymous &&
        exitingSave &&
        authReadyRef.current &&
        !pendingSignupRef.current &&
        !authGateErrorRef.current &&
        exitingSave.ownerId === exitingUser.uid &&
        !myBanRef.current &&
        !cloudLoadFailedRef.current &&
        (isDirtyForCloudRef.current || syncInFlightRef.current || !hasCloudDocRef.current)
      ) {
        const flushResult = await flushCloudSync();
        if (!flushResult.ok) {
          // Keep local cache intact and refuse to wipe/sign out silently while progress is unsaved
          showToast(
            flushResult.error
              ? `Could not save before sign out: ${flushResult.error}`
              : 'Progress has not finished saving yet. Please try signing out again.'
          );
          return;
        }
      }
      if (exitingUser) {
        clearUidLocalCache(exitingUser.uid);
      }
    clearAllUidLocalCaches();
    purgeLegacyGuestStorage();
    markReturningDeviceHint();
    activeUidRef.current = null;
    setMyBan(null);
    myBanRef.current = null;
    setIsServerVerifiedAdmin(false);
    isServerVerifiedAdminRef.current = false;
    setPendingSignup(null);
    pendingSignupRef.current = null;
    setAuthGateError(null);
    authGateErrorRef.current = null;
    setAccountRecord(null);
    hasCloudDocRef.current = false;
    setHasCloudDoc(false);
    lastCloudSnapshotRef.current = null;
    isDirtyForCloudRef.current = false;
    saveVersionRef.current = 0;
    discreteVersionRef.current = 0;
    lastConfirmedSaveVersionRef.current = 0;
    lastConfirmedDiscreteVersionRef.current = 0;
    lastKeepaliveVersionRef.current = 0;
    activeDirtyTxRef.current = null;
    retryAttemptRef.current = 0;
    if (promptSaveTimerRef.current) {
      window.clearTimeout(promptSaveTimerRef.current);
      promptSaveTimerRef.current = null;
    }
    if (retrySaveTimerRef.current) {
      window.clearTimeout(retrySaveTimerRef.current);
      retrySaveTimerRef.current = null;
    }
    if (initSyncTimerRef.current) {
      window.clearTimeout(initSyncTimerRef.current);
      initSyncTimerRef.current = null;
    }
    syncInFlightRef.current = false;
    syncPromiseRef.current = null;
    cloudLoadFailedRef.current = false;
    setOfflinePopup(null);
    setRawLeaderboardEntries([]);
    setActiveTab('home');
    setAuthGateMode('login');
    setAuthRedirectNotice('Signed out cleanly. Your progress was saved to the cloud.');
    replaceBrowserUrl('/login', false);

    saveRef.current = null;
    setSave(null);

      await signOut(auth);
      showToast('Signed out cleanly. All progress saved.');
    } finally {
      isSigningOutRef.current = false;
    }
  }, [flushCloudSync, flushEventClicks, showToast]);

  const handleSignIn = useCallback(async () => {
    if (auth.currentUser) {
      await handleSignOut();
    }
    await signInWithPopup(auth, googleProvider);
  }, [handleSignOut]);

  const handleEmailPasswordSignIn = useCallback(
    async (email: string, password: string) => {
      if (auth.currentUser) {
        await handleSignOut();
      }
      try {
        await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        void reportAuthDiagnosticToServer({
          context: 'email_password_sign_in',
          code,
          summary: err instanceof Error ? err.message : 'Email sign-in error',
        });
        throw new Error(getFriendlyErrorMessage(err, 'Unable to sign in with email and password.'));
      }
    },
    [handleSignOut]
  );

  const handleEmailPasswordSignUp = useCallback(
    async (email: string, password: string, confirmPassword: string) => {
      const normalizedEmail = email.trim().toLowerCase();
      const pwdCheck = validatePasswordStrength(password);
      if (!pwdCheck.valid) {
        throw new Error(pwdCheck.errors[0] || 'Password must be at least 8 characters long.');
      }
      if (password !== confirmPassword) {
        throw new Error('Password and Confirm Password must match.');
      }
      if (auth.currentUser) {
        await handleSignOut();
      }
      try {
        const cred = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
        await sendEmailVerification(cred.user).catch(() => {});
      } catch (err) {
        const code =
          err && typeof err === 'object' && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        void reportAuthDiagnosticToServer({
          context: 'email_password_sign_up',
          code,
          summary: err instanceof Error ? err.message : 'Email sign-up error',
        });
        throw new Error(getFriendlyErrorMessage(err, 'Unable to create your account right now.'));
      }
    },
    [handleSignOut]
  );

  const handleSendVerificationEmail = useCallback(async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Sign in required before sending a verification email.');
    }
    try {
      await sendEmailVerification(currentUser);
    } catch (err) {
      throw new Error(
        getFriendlyErrorMessage(err, 'Unable to send verification email right now.')
      );
    }
  }, []);

  const handleRefreshAuthVerification = useCallback(async (): Promise<boolean> => {
    const currentUser = auth.currentUser;
    if (!currentUser) return false;
    await currentUser.reload();
    await currentUser.getIdToken(true);
    const verified = await getTokenVerifiedStatus(currentUser);

    setAuthUser(currentUser);
    setPendingSignup((prev) =>
      prev && prev.uid === currentUser.uid ? { ...prev, emailVerified: verified } : prev
    );

    if (hasCloudDoc && saveRef.current && saveRef.current.ownerId === currentUser.uid) {
      const updatedAcc = await backfillExistingAccountRecords({
        user: currentUser,
        existingSave: saveRef.current,
        isServerVerifiedOwner: isServerVerifiedAdminRef.current,
      });
      if (updatedAcc) {
        setAccountRecord(updatedAcc);
      }
    }
    return verified;
  }, [hasCloudDoc]);

  const handleSendPasswordReset = useCallback(async (email: string) => {
    try {
      await sendPasswordResetEmail(auth, email.trim().toLowerCase());
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err, 'Could not send password reset email.'));
    }
  }, []);

  const handleCreateAccount = useCallback(
    async (params: { username: string; password: string; confirmPassword: string }) => {
      const currentUser = auth.currentUser;
      const signup = pendingSignupRef.current;
      if (!currentUser || !signup || currentUser.uid !== signup.uid) {
        throw new Error('Your sign-in session expired. Please sign in again.');
      }
      const created = await createRegisteredAccount({
        user: currentUser,
        username: params.username,
        password: params.password,
        confirmPassword: params.confirmPassword,
        isServerVerifiedOwner: isServerVerifiedAdminRef.current && signup.isOwner,
      });
      if (auth.currentUser?.uid !== currentUser.uid) return;

      purgeLegacyGuestStorage();
      markReturningDeviceHint();
      lastCloudSnapshotRef.current = created.saved;
      hasCloudDocRef.current = true;
      setHasCloudDoc(true);
      setAccountRecord(created.account);
      saveRef.current = created.saved;
      setSave(created.saved);
      writeLocalSaveForContext(created.saved, currentUser.uid);
      pendingSignupRef.current = null;
      setPendingSignup(null);
      saveVersionRef.current = 0;
      isDirtyForCloudRef.current = false;
      setLastSyncedAtMs(Date.now());
      setSyncStatus('saved');
      setActiveTab('home');
      replaceBrowserUrl('/', false);
      showToast(`Welcome, ${created.saved.username}! Account created.`);
    },
    [showToast]
  );

  const handleLinkPassword = useCallback(
    async (password: string, confirmPassword: string) => {
      const currentUser = auth.currentUser;
      const currentSave = saveRef.current;
      if (!currentUser || !currentSave) throw new Error('Sign in required.');
      const updatedAcc = await linkPasswordToExistingAccount({
        user: currentUser,
        password,
        confirmPassword,
        username: currentSave.username,
        isVerifiedOwner: currentSave.isVerifiedOwner,
      });
      setAccountRecord(updatedAcc);
      setAuthUser(currentUser);
      showToast('Password credential linked to your account.');
    },
    [showToast]
  );

  const handleReloadSelfCloudSave = useCallback(
    async (reason: 'grant' | 'reset' = 'grant') => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;
      const uid = currentUser.uid;
      if (reason === 'reset') {
        clearUidLocalCache(uid);
      }
      const cloud = await loadPlayerCloudSave(uid);
      if (cloud && auth.currentUser?.uid === uid) {
        const sanitizedCloud: PlayerSaveData = {
          ...cloud,
          ownerId: uid,
          isVerifiedOwner: isServerVerifiedAdminRef.current && cloud.isVerifiedOwner === true,
        };
        lastCloudSnapshotRef.current = sanitizedCloud;
        saveRef.current = sanitizedCloud;
        setSave(sanitizedCloud);
        writeLocalSaveForContext(sanitizedCloud, uid);
        saveVersionRef.current = 0;
        isDirtyForCloudRef.current = false;
        if (reason === 'reset') {
          setOfflinePopup(null);
          setSyncStatus('saved');
          setLastSyncedAtMs(Date.now());
          showToast('Your gameplay progress has been reset to starting state.');
        } else {
          showToast('Account refreshed with granted items.');
        }
      }
    },
    [showToast]
  );

  const handleUpdateUsername = useCallback(async (newName: string) => {
    const currentUser = auth.currentUser;
    const currentSave = saveRef.current;
    if (!currentUser || !currentSave) throw new Error('Sign in to change your username.');
    const updated = await updateUsernameAtomic({
      currentSave,
      newUsername: newName,
      isServerVerifiedOwner: isServerVerifiedAdminRef.current,
    });
    if (auth.currentUser?.uid !== currentUser.uid) return;
    if (lastCloudSnapshotRef.current) {
      lastCloudSnapshotRef.current = {
        ...lastCloudSnapshotRef.current,
        username: updated.username,
        isVerifiedOwner: updated.isVerifiedOwner,
      };
    }
    saveRef.current = updated;
    setSave(updated);
    writeLocalSaveForContext(updated, currentUser.uid);
    broadcastProgressUpdate(currentUser.uid, updated, null);
  }, [broadcastProgressUpdate]);

  const claimableAchievementsCount = useMemo(() => {
    if (!save) return 0;
    return ACHIEVEMENTS.filter(
      (a) =>
        !save.claimedAchievementIds.includes(a.id) &&
        getAchievementProgress(a, save) >= a.targetValue
    ).length;
  }, [save]);

  const visibleAnnouncements = announcements.filter((a) => !dismissedAnnIds.includes(a.id));

  // Gate 1: Wait until authenticated session check completes before exposing any game routes
  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B1E] px-4 py-12 text-[#F8FAFC]">
        <div className="w-full max-w-sm rounded-3xl border border-[#2D3B73] bg-[#0D1433] p-8 text-center shadow-2xl">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-3 border-[#233063] border-t-amber-400" />
          <p className="font-display mt-4 text-lg font-extrabold text-white">
            Click the Coin
          </p>
          <p className="mt-1 text-xs font-medium text-[#B8C4E8]">
            Checking your registered account session...
          </p>
        </div>
      </div>
    );
  }

  // Gate 2: Mandatory Registration / Authentication Gate (No guest mode or unauthenticated gameplay)
  if (!authUser || authUser.isAnonymous) {
    return (
      <AuthGateView
        mode={authGateMode}
        redirectNotice={authRedirectNotice}
        onModeChange={(nextMode) => {
          setAuthGateMode(nextMode);
          setAuthRedirectNotice(null);
          replaceBrowserUrl(nextMode === 'login' ? '/login' : '/signup', true);
        }}
        onGoogleAuth={handleSignIn}
        onEmailPasswordSignIn={handleEmailPasswordSignIn}
        onEmailPasswordSignUp={handleEmailPasswordSignUp}
        onSendPasswordReset={handleSendPasswordReset}
      />
    );
  }

  // Full-screen suspension gate for banned accounts
  if (myBan) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F4EF] px-4 py-12 text-[#1D222B]">
        <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-8 text-center shadow-lg">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <Ban className="h-7 w-7" />
          </div>
          <h1 className="font-display mt-5 text-2xl font-extrabold text-[#1D222B]">
            Account Suspended
          </h1>
          <p className="mt-2 text-sm text-[#5C6470]">
            Your access to Click the Coin is currently suspended.
          </p>
          <div className="mt-5 space-y-2 rounded-2xl border border-[#EFECE5] bg-[#FAF8F2] p-4 text-left text-xs">
            <p>
              <span className="font-bold text-[#1D222B]">Duration:</span>{' '}
              <span className="font-semibold text-red-700">{myBan.durationLabel}</span>
            </p>
            <p>
              <span className="font-bold text-[#1D222B]">Status:</span>{' '}
              {myBan.expiresAtMs === 0
                ? 'Permanent suspension'
                : `Lifts on ${new Date(myBan.expiresAtMs).toLocaleString()}`}
            </p>
            <p>
              <span className="font-bold text-[#1D222B]">Reason:</span>{' '}
              <span className="text-[#5C6470]">{myBan.reason}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="mt-6 w-full rounded-xl bg-[#1D222B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#323A48]"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  // Account conflict / unverified email gate (never falls back to another profile)
  if (authGateError && authUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6F4EF] px-4 py-12 text-[#1D222B]">
        <div className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-8 text-center shadow-lg">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <AlertTriangle className="h-7 w-7" />
          </div>
          <h1 className="font-display mt-5 text-2xl font-extrabold text-[#1D222B]">
            Account Verification Required
          </h1>
          <p className="mt-2 text-sm text-[#5C6470]">{authGateError}</p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="mt-6 w-full rounded-xl bg-[#1D222B] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#323A48]"
          >
            Sign Out &amp; Use Another Account
          </button>
        </div>
      </div>
    );
  }

  // Dedicated Sign-Up Page for authenticated emails never registered on Click the Coin
  if (pendingSignup && authUser && pendingSignup.uid === authUser.uid) {
    return (
      <CreateAccountView
        uid={pendingSignup.uid}
        email={pendingSignup.email}
        emailVerified={pendingSignup.emailVerified}
        hasPasswordProvider={pendingSignup.hasPasswordProvider}
        isServerVerifiedOwner={isServerVerifiedAdmin && pendingSignup.isOwner}
        onCreateAccount={handleCreateAccount}
        onSendVerificationEmail={handleSendVerificationEmail}
        onRefreshVerification={handleRefreshAuthVerification}
        onCancelSignOut={handleSignOut}
      />
    );
  }

  // Require loaded registered save matching the authenticated UID before rendering any game screen
  if (!save || save.ownerId !== authUser.uid) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B1E] px-4 py-12 text-[#F8FAFC]">
        <div className="w-full max-w-sm rounded-3xl border border-[#2D3B73] bg-[#0D1433] p-8 text-center shadow-2xl">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-3 border-[#233063] border-t-amber-400" />
          <p className="font-display mt-4 text-lg font-extrabold text-white">
            Loading Account
          </p>
          <p className="mt-1 text-xs font-medium text-[#B8C4E8]">
            Fetching your registered player profile and save...
          </p>
        </div>
      </div>
    );
  }

  // Maintenance gate for non-owner players
  if (gameConfig.maintenanceMode && !isServerVerifiedAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B1E] px-4 py-12 text-[#F8FAFC]">
        <div className="w-full max-w-md rounded-3xl border border-[#2D3B73] bg-[#0D1433] p-8 text-center shadow-2xl">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300">
            <Wrench className="h-7 w-7" />
          </div>
          <h1 className="font-display mt-5 text-2xl font-extrabold text-white">
            Under Maintenance
          </h1>
          <p className="mt-2 text-sm text-[#B8C4E8]">
            Click the Coin is briefly paused for updates. All player balances, coins, and rankings are safe and will return shortly.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="mt-6 w-full rounded-xl border border-[#2D3B73] px-4 py-3 text-sm font-bold text-white hover:bg-white/10"
          >
            Sign Out ({save.username})
          </button>
        </div>
      </div>
    );
  }

  const effectiveMaxRebirthLevel = getMaxRebirthLevelForTime(part2Released);

  return (
    <div className="relative min-h-screen bg-[#070B1E] text-[#F8FAFC]">
      <FestiveBackdrop enabled={true} part2Released={part2Released} />

      <div className="relative z-10">
        <TopNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          signedInUser={{
            uid: authUser.uid,
            username: save.username,
            isVerifiedOwner: isServerVerifiedAdmin && save.isVerifiedOwner,
          }}
          onAuthClick={() => setActiveTab('profile')}
          hasClaimableRewards={
            (gameConfig.dailyRewardsEnabled && canClaimDaily) || claimableAchievementsCount > 0
          }
          isAdminOwner={isServerVerifiedAdmin}
          syncStatus={syncStatus}
        />

        {/* Global Active Announcements Banner */}
        {visibleAnnouncements.length > 0 && (
          <div className="border-b border-amber-400/30 bg-[#111942]/92 backdrop-blur-sm">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5 text-xs">
                <Megaphone className="h-4 w-4 shrink-0 text-amber-300" />
                <div className="min-w-0 truncate">
                  <span className="font-bold text-white">
                    {visibleAnnouncements[0].title}:
                  </span>{' '}
                  <span className="text-[#CBD5F5]">{visibleAnnouncements[0].message}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDismissedAnnIds((prev) => [...prev, visibleAnnouncements[0].id])
                }
                aria-label="Dismiss announcement"
                className="shrink-0 rounded-lg p-1 text-[#B8C4E8] hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <main>
          {activeTab === 'home' && (
            <GameStage
              save={save}
              onCoinClick={handleCoinClick}
              onBuyUpgrade={handleBuyUpgrade}
              onNavigate={setActiveTab}
              canClaimDaily={canClaimDaily && gameConfig.dailyRewardsEnabled}
              muted={muted}
              onToggleMute={handleToggleMute}
              claimableAchievementsCount={claimableAchievementsCount}
              eventMultiplier={activeEventMultiplier}
              eventName={gameConfig.eventName}
              tempBoostMultiplier={activeTempBoostMult}
              part2Released={part2Released}
              eventConfig={eventConfig}
              eventProgress={eventProgress}
              pendingLocalClicks={pendingLocalClicks}
              serverTimeOffsetMs={serverTimeOffsetMs}
              onOpenWheel={() => {
                if (pendingClicksRef.current > 0) void flushEventClicks();
                setShowWheelModal(true);
              }}
              onOpenEventShop={() => {
                if (pendingClicksRef.current > 0) void flushEventClicks();
                setShopSectionTab('event_shop');
                setActiveTab('shop');
              }}
            />
          )}

          {activeTab === 'coins' && (
            <CoinShopView
              save={save}
              eventMultiplier={activeEventMultiplier}
              tempBoostMultiplier={activeTempBoostMult}
              ownedEventCoinIds={eventProgress?.ownedEventCoinIds ?? []}
              onBuyCoin={handleBuyCoin}
              onEquipCoin={handleEquipCoin}
              equippingCoinId={equippingCoinId}
              onOpenPremiumShop={() => {
                setShopSectionTab('event_shop');
                setActiveTab('shop');
              }}
            />
          )}

          {activeTab === 'shop' && (
            <PremiumShopView
              save={save}
              currentUserUid={authUser?.uid ?? null}
              paymentStatus={paymentStatus}
              shopEnabled={gameConfig.shopEnabled}
              isAdminOwner={isServerVerifiedAdmin && Boolean(authUser)}
              isSignedIn={Boolean(authUser)}
              eventMultiplier={activeEventMultiplier}
              tempBoostMultiplier={activeTempBoostMult}
              eventConfig={eventConfig}
              eventProgress={eventProgress}
              serverTimeOffsetMs={serverTimeOffsetMs}
              initialSection={shopSectionTab}
              onBuyEventCoin={handleBuyEventCoin}
              onSpinWheel={handleSpinWheel}
              onEquipCoin={handleEquipCoin}
              equippingCoinId={equippingCoinId}
              onPromptSignIn={() => setActiveTab('profile')}
              onNotify={showToast}
            />
          )}

          {activeTab === 'achievements' && (
            <AchievementsView
              save={save}
              canClaimDaily={canClaimDaily}
              dailyRewardMultiplier={gameConfig.dailyRewardMultiplier}
              dailyRewardsEnabled={gameConfig.dailyRewardsEnabled}
              rebirthing={rebirthing}
              part2Released={part2Released}
              onClaimDaily={handleClaimDaily}
              onClaimAchievement={handleClaimAchievement}
              onRequestRebirth={() => {
                setRebirthError(null);
                setShowRebirthModal(true);
              }}
            />
          )}

          {activeTab === 'leaderboard' &&
            (!gameConfig.leaderboardEnabled && !isServerVerifiedAdmin ? (
              <div className="mx-auto max-w-3xl px-4 py-16">
                <div className="rounded-3xl border border-[#2D3B73] bg-[#0D1433]/92 p-10 text-center shadow-lg">
                  <h1 className="font-display text-2xl font-extrabold text-white">
                    Leaderboard Temporarily Paused
                  </h1>
                  <p className="mt-2 text-sm text-[#B8C4E8]">
                    The global Top 100 leaderboard is briefly offline for maintenance. Your lifetime earnings continue to save normally.
                  </p>
                </div>
              </div>
            ) : (
              <LeaderboardView
                entries={rankedLeaderboard.topEntries}
                playerRank={rankedLeaderboard.playerRank}
                playerEntry={rankedLeaderboard.playerEntry}
                totalPlayers={rankedLeaderboard.totalPlayers}
                currentUid={authUser ? authUser.uid : null}
                loading={leaderboardLoading}
                error={leaderboardError}
                category={leaderboardCategory}
                lastUpdatedMs={lastLeaderboardUpdatedMs}
                onCategoryChange={setLeaderboardCategory}
                onRefresh={() => void loadLeaderboard(false)}
              />
            ))}

          {activeTab === 'profile' && (
            <ProfileView
              save={save}
              authUser={{
                uid: authUser.uid,
                email: authUser.email,
                displayName: authUser.displayName,
                emailVerified:
                  accountRecord?.emailVerified ?? Boolean(authUser.emailVerified),
                hasPasswordProvider: authUser.providerData.some(
                  (p) => p.providerId === 'password'
                ),
              }}
              accountRecord={accountRecord}
              authLoading={!authReady}
              syncStatus={syncStatus}
              syncMessage={syncMessage}
              lastSyncedAtMs={lastSyncedAtMs}
              muted={muted}
              eventProgress={eventProgress}
              serverTimeOffsetMs={serverTimeOffsetMs}
              part2Released={part2Released}
              onToggleMute={handleToggleMute}
              onSendVerificationEmail={handleSendVerificationEmail}
              onRefreshVerification={handleRefreshAuthVerification}
              onSendPasswordReset={handleSendPasswordReset}
              onLinkPassword={handleLinkPassword}
              onSignOut={handleSignOut}
              onUpdateUsername={handleUpdateUsername}
              onForceSync={async () => {
                const res = await flushCloudSync();
                if (res.ok) {
                  showToast('All progress saved to cloud.');
                } else {
                  showToast(res.error || 'Could not save progress right now.');
                }
              }}
            />
          )}

          {activeTab === 'admin' && isServerVerifiedAdmin && Boolean(authUser) && authReady && (
            <AdminPanelView
              currentUserUid={authUser?.uid ?? null}
              gameConfig={gameConfig}
              eventConfig={eventConfig}
              onConfigUpdated={(next) => setGameConfig(next)}
              onEventConfigUpdated={(next) => setEventConfig(next)}
              onAnnouncementsUpdated={() => void refreshPublicSystemState()}
              onSelfGranted={(reason) => void handleReloadSelfCloudSave(reason)}
              onNotify={showToast}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {showWheelModal && (
        <NewYearWheelPanel
          mode="modal"
          open={showWheelModal}
          onClose={() => setShowWheelModal(false)}
          userId={authUser.uid}
          balance={save.balance}
          eventConfig={eventConfig}
          eventProgress={eventProgress}
          serverTimeOffsetMs={serverTimeOffsetMs}
          onSpinRequest={handleSpinWheel}
          onEquipCoin={handleEquipCoin}
          equippingCoinId={equippingCoinId}
        />
      )}

      {offlinePopup && (
        <OfflineEarningsModal
          earned={offlinePopup.earned}
          awayMs={offlinePopup.awayMs}
          mpsRate={offlinePopup.mpsRate}
          onClaim={handleClaimOffline}
        />
      )}

      {showRebirthModal && !isMaxRebirthLevel(save.rebirthCount, effectiveMaxRebirthLevel) && (
        <RebirthConfirmModal
          currentRebirths={save.rebirthCount}
          currentMult={getRebirthMultiplier(save.rebirthCount)}
          nextMult={getRebirthMultiplier(save.rebirthCount + 1)}
          requiredMoney={getNextRebirthThreshold(save.rebirthCount, effectiveMaxRebirthLevel)}
          currentBalance={save.balance}
          submitting={rebirthing}
          error={rebirthError}
          onConfirm={() => void handleConfirmRebirth()}
          onCancel={() => {
            if (!rebirthing) {
              setRebirthError(null);
              setShowRebirthModal(false);
            }
          }}
        />
      )}

      {/* Subtle toast feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-xl border border-amber-400/40 bg-[#10183D]/95 px-4 py-2.5 text-xs font-semibold text-white shadow-xl backdrop-blur-sm md:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ClickTheCoinApp />
    </ErrorBoundary>
  );
}
