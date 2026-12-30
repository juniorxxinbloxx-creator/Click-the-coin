import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  COINS,
  createInitialSave,
  EVENT_COIN_IDS,
  getEffectiveMps,
  MAX_REBIRTH_LEVEL,
  PREMIUM_COIN_IDS,
} from '../game/economy';
import { normalizeTempBoostMultiplier } from '../game/newYearEvent';
import type {
  LeaderboardEntry,
  PlayerSaveData,
  TempBoostMultiplier,
  ValidationReceipt,
} from '../game/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { resolveApiUrl } from './apiConfig';

const VALID_COIN_IDS = new Set(COINS.map((c) => c.id));
const PREMIUM_COIN_ID_SET = new Set<string>(PREMIUM_COIN_IDS);
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
export const VERIFIED_OWNER_USERNAME = 'junior_owner';
const VERIFIED_OWNER_EMAIL = 'juniorxxinbloxx@gmail.com';

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = 12_000
): Promise<Response> {
  if (init.keepalive) {
    return fetch(input, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function isVerifiedOwnerSession(
  user: { email?: string | null; emailVerified?: boolean } | null
): boolean {
  return Boolean(
    user &&
    user.emailVerified === true &&
    user.email?.toLowerCase() === VERIFIED_OWNER_EMAIL
  );
}

function toMs(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value) {
    try {
      return (value as Timestamp).toMillis();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function isReservedOwnerUsername(username: string): boolean {
  return username.trim().toLowerCase() === VERIFIED_OWNER_USERNAME;
}

export function sanitizeUsername(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20);
  if (cleaned.length >= 3) return cleaned;
  return `${cleaned}Player`.slice(0, 20);
}

export function isValidUsernameFormat(raw: string): boolean {
  return USERNAME_REGEX.test(raw.trim());
}

const FORBIDDEN_PLACEHOLDER_USERNAMES = new Set([
  'guest',
  'guestplayer',
  'anonymous',
  'anon',
  'loading',
  'coinplayer',
]);

export function isGenuineRegisteredLeaderboardEntry(data: {
  userId: string;
  username: string;
  isVerifiedOwner: boolean;
}): boolean {
  const uid = data.userId.trim();
  const uname = data.username.trim();
  const lower = uname.toLowerCase();
  if (!uid || uid === 'guest' || uid === 'anonymous') return false;
  if (!USERNAME_REGEX.test(uname)) return false;
  if (FORBIDDEN_PLACEHOLDER_USERNAMES.has(lower)) return false;
  if (lower.startsWith('e2e_')) return false;
  if (data.isVerifiedOwner && uname !== VERIFIED_OWNER_USERNAME) return false;
  return true;
}

export function buildDefaultUsernameForAccount(
  user: { uid: string; displayName?: string | null; email?: string | null },
  isServerVerifiedOwner: boolean
): string {
  if (isServerVerifiedOwner) {
    return VERIFIED_OWNER_USERNAME;
  }
  const raw =
    user.displayName?.replace(/\s+/g, '_') ||
    user.email?.split('@')[0] ||
    `Player_${user.uid.slice(0, 6)}`;
  const candidate = sanitizeUsername(raw);
  const lower = candidate.toLowerCase();
  if (
    lower === VERIFIED_OWNER_USERNAME ||
    FORBIDDEN_PLACEHOLDER_USERNAMES.has(lower)
  ) {
    return sanitizeUsername(`Player_${user.uid.slice(0, 6)}`);
  }
  return candidate;
}

export function sanitizeSavePayload(
  save: PlayerSaveData,
  uid: string,
  trustServerVerifiedFlag = false
): PlayerSaveData {
  const ownedUnique = Array.from(
    new Set(
      save.ownedCoinIds.filter(
        (id) =>
          VALID_COIN_IDS.has(id) &&
          (trustServerVerifiedFlag || (!PREMIUM_COIN_ID_SET.has(id) && !EVENT_COIN_IDS.has(id)))
      )
    )
  );
  if (!ownedUnique.includes('bronze_starter')) {
    ownedUnique.unshift('bronze_starter');
  }
  const boundedCoins = ownedUnique.slice(0, 30);
  const equipped = boundedCoins.includes(save.equippedCoinId)
    ? save.equippedCoinId
    : boundedCoins[0];

  const cleanClickLevels: Record<string, number> = {};
  for (const [k, v] of Object.entries(save.clickUpgradeLevels).slice(0, 20)) {
    const safe = Math.max(0, Math.min(1000, Math.floor(Number(v) || 0)));
    if (safe > 0) cleanClickLevels[k] = safe;
  }

  const cleanMpsLevels: Record<string, number> = {};
  for (const [k, v] of Object.entries(save.mpsUpgradeLevels).slice(0, 20)) {
    const safe = Math.max(0, Math.min(1000, Math.floor(Number(v) || 0)));
    if (safe > 0) cleanMpsLevels[k] = safe;
  }

  const balance = Math.max(0, Math.min(1e30, Number.isFinite(save.balance) ? save.balance : 0));
  const runEarnings = Math.max(
    0,
    Math.min(1e30, Number.isFinite(save.runEarnings) ? save.runEarnings : 0)
  );
  const lifetimeEarnings = Math.max(
    runEarnings,
    Math.min(1e30, Number.isFinite(save.lifetimeEarnings) ? save.lifetimeEarnings : 0)
  );
  const maxLifetimeEarnings = Math.max(
    lifetimeEarnings,
    Math.min(1e30, Number.isFinite(save.maxLifetimeEarnings) ? save.maxLifetimeEarnings : 0)
  );

  const safeDate = /^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(save.lastDailyClaimDate)
    ? save.lastDailyClaimDate
    : '';

  const nowMs = Date.now();
  const safeSavedMs =
    Number.isFinite(save.lastSavedAtMs) && save.lastSavedAtMs >= 1600000000000
      ? Math.min(save.lastSavedAtMs, nowMs + 60_000)
      : nowMs;

  return {
    ownerId: uid,
    username: sanitizeUsername(save.username),
    balance: Math.round(balance * 10000) / 10000,
    lifetimeEarnings: Math.round(lifetimeEarnings * 10000) / 10000,
    maxLifetimeEarnings: Math.round(maxLifetimeEarnings * 10000) / 10000,
    runEarnings: Math.round(runEarnings * 10000) / 10000,
    totalClicks: Math.max(0, Math.min(999999999999, Math.floor(save.totalClicks || 0))),
    clickUpgradeLevels: cleanClickLevels,
    mpsUpgradeLevels: cleanMpsLevels,
    ownedCoinIds: boundedCoins,
    equippedCoinId: equipped,
    claimedAchievementIds: Array.from(
      new Set(
        save.claimedAchievementIds.filter(
          (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 60
        )
      )
    ).slice(0, 50),
    rebirthCount: Math.max(0, Math.min(10000, Math.floor(save.rebirthCount || 0))),
    loginStreak: Math.max(0, Math.min(36500, Math.floor(save.loginStreak || 0))),
    lastDailyClaimDate: safeDate,
    isVerifiedOwner: trustServerVerifiedFlag ? save.isVerifiedOwner === true : false,
    hasDoubleMoney: trustServerVerifiedFlag ? save.hasDoubleMoney === true : false,
    premiumPurchases: trustServerVerifiedFlag
      ? Array.from(
          new Set(
            (Array.isArray(save.premiumPurchases) ? save.premiumPurchases : []).filter(
              (id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 40
            )
          )
        ).slice(0, 10)
      : [],
    lastSavedAtMs: safeSavedMs,
    createdAtMs: save.createdAtMs || nowMs,
  };
}

export async function validateProgressOnServer(
  previous: PlayerSaveData | null,
  next: PlayerSaveData
): Promise<ValidationReceipt> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    return {
      accepted: false,
      reason: 'Authenticated player account required.',
      maxAllowedDelta: 0,
      serverTimeMs: Date.now(),
      signature: '',
    };
  }
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = await user.getIdToken().catch(() => null);
    if (!token) {
      return {
        accepted: false,
        reason: 'Valid authentication token required.',
        maxAllowedDelta: 0,
        serverTimeMs: Date.now(),
        signature: '',
      };
    }
    headers.Authorization = `Bearer ${token}`;
    const res = await fetchWithTimeout(
      resolveApiUrl('/api/validate-progress'),
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
        ownerId: next.ownerId,
        previous: previous
          ? {
              balance: previous.balance,
              lifetimeEarnings: previous.lifetimeEarnings,
              runEarnings: previous.runEarnings,
              totalClicks: previous.totalClicks,
              clickUpgradeLevels: previous.clickUpgradeLevels,
              mpsUpgradeLevels: previous.mpsUpgradeLevels,
              ownedCoinIds: previous.ownedCoinIds,
              equippedCoinId: previous.equippedCoinId,
              rebirthCount: previous.rebirthCount,
              hasDoubleMoney: previous.hasDoubleMoney === true,
              lastSavedAtMs: previous.lastSavedAtMs,
            }
          : null,
        next: {
          balance: next.balance,
          lifetimeEarnings: next.lifetimeEarnings,
          runEarnings: next.runEarnings,
          totalClicks: next.totalClicks,
          clickUpgradeLevels: next.clickUpgradeLevels,
          mpsUpgradeLevels: next.mpsUpgradeLevels,
          ownedCoinIds: next.ownedCoinIds,
          equippedCoinId: next.equippedCoinId,
          rebirthCount: next.rebirthCount,
          hasDoubleMoney: next.hasDoubleMoney === true,
          lastSavedAtMs: next.lastSavedAtMs,
        },
      }),
      },
      10_000
    );
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { reason?: string };
      return {
        accepted: false,
        reason: payload.reason || 'Validation failed on server.',
        maxAllowedDelta: 0,
        serverTimeMs: Date.now(),
        signature: '',
      };
    }
    return (await res.json()) as ValidationReceipt;
  } catch {
    // Allow graceful offline resilience only when an authenticated non-anonymous session is active
    return {
      accepted: true,
      maxAllowedDelta: Number.POSITIVE_INFINITY,
      serverTimeMs: Date.now(),
      signature: 'offline-fallback',
    };
  }
}

export async function loadPlayerCloudSave(uid: string): Promise<PlayerSaveData | null> {
  const path = `players/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'players', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    const fallback = createInitialSave(uid, String(data.username || `Player_${uid.slice(0, 6)}`));
    const rawBalance = Math.max(0, Number(data.balance || 0));
    const rawRun = Math.max(0, Number(data.runEarnings || 0));
    const rawLifetime = Math.max(rawRun, Number(data.lifetimeEarnings || 0));
    const rawMaxLifetime = Math.max(
      rawLifetime,
      rawBalance,
      Number(data.maxLifetimeEarnings || 0)
    );
    const sanitized = sanitizeSavePayload(
      {
        ...fallback,
        ownerId: String(data.ownerId || uid),
        username: String(data.username || fallback.username),
        balance: rawBalance,
        lifetimeEarnings: rawLifetime,
        maxLifetimeEarnings: rawMaxLifetime,
        runEarnings: rawRun,
        totalClicks: Number(data.totalClicks || 0),
        clickUpgradeLevels: (data.clickUpgradeLevels as Record<string, number>) || {},
        mpsUpgradeLevels: (data.mpsUpgradeLevels as Record<string, number>) || {},
        ownedCoinIds: Array.isArray(data.ownedCoinIds)
          ? data.ownedCoinIds.map(String)
          : ['bronze_starter'],
        equippedCoinId: String(data.equippedCoinId || 'bronze_starter'),
        claimedAchievementIds: Array.isArray(data.claimedAchievementIds)
          ? data.claimedAchievementIds.map(String)
          : [],
        rebirthCount: Number(data.rebirthCount || 0),
        loginStreak: Number(data.loginStreak || 0),
        lastDailyClaimDate: String(data.lastDailyClaimDate || ''),
        isVerifiedOwner: data.isVerifiedOwner === true,
        hasDoubleMoney: data.hasDoubleMoney === true,
        premiumPurchases: Array.isArray(data.premiumPurchases)
          ? data.premiumPurchases.map(String)
          : [],
        lastSavedAtMs: toMs(data.lastSavedAtMs, Date.now()),
        createdAtMs: toMs(data.createdAt, Date.now()),
      },
      uid,
      true
    );
    // Preserve exact server numeric values so subsequent monotonic updates never fail from rounding down
    return {
      ...sanitized,
      balance: rawBalance,
      runEarnings: rawRun,
      lifetimeEarnings: rawLifetime,
      maxLifetimeEarnings: rawMaxLifetime,
      totalClicks: Math.max(0, Math.floor(Number(data.totalClicks || 0))),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function isUsernameAvailable(
  desiredUsername: string,
  currentUid: string
): Promise<boolean> {
  const key = desiredUsername.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(key)) return false;
  if (key === VERIFIED_OWNER_USERNAME && !isVerifiedOwnerSession(auth.currentUser)) {
    return false;
  }
  const path = `usernames/${key}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', key));
    if (!snap.exists()) return true;
    return snap.data().ownerId === currentUid;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function syncPlayerAndLeaderboard(params: {
  previous: PlayerSaveData | null;
  next: PlayerSaveData;
  isNewCloudDoc: boolean;
  isServerVerifiedOwner?: boolean;
  eventMultiplier?: number;
  tempBoostMultiplier?: TempBoostMultiplier;
}): Promise<{ saved: PlayerSaveData; receipt: ValidationReceipt }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Must be signed in to save to the cloud.');
  }
  const uid = user.uid;
  if (params.next.ownerId && params.next.ownerId !== uid) {
    throw new Error('Account identity mismatch: refusing cross-account write.');
  }
  if (params.previous && params.previous.ownerId !== uid) {
    throw new Error('Baseline account mismatch: refusing to merge another account.');
  }
  const clean = sanitizeSavePayload(params.next, uid, false);
  const safeEventMult =
    typeof params.eventMultiplier === 'number' &&
    Number.isFinite(params.eventMultiplier) &&
    params.eventMultiplier >= 1 &&
    params.eventMultiplier <= 10
      ? params.eventMultiplier
      : 1;
  // Require real verified Firebase Auth owner email; server/Firestore rules still strictly verify original owner UID
  const ownerSession = isVerifiedOwnerSession(user);

  const playerRef = doc(db, 'players', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);

  let effectiveIsNew = params.isNewCloudDoc;
  let existingPlayerData: Record<string, unknown> | null = null;
  let existingLbData: Record<string, unknown> | null = null;
  let existingEventCoinIds: string[] = [];

  if (!effectiveIsNew) {
    const eventRef = doc(db, 'newYearEvent', uid);
    const [playerSnap, lbSnap, eventSnap] = await Promise.all([
      getDoc(playerRef),
      getDoc(leaderboardRef).catch(() => null),
      getDoc(eventRef).catch(() => null),
    ]);
    if (!playerSnap.exists()) {
      effectiveIsNew = true;
    } else {
      existingPlayerData = playerSnap.data();
    }
    if (lbSnap && lbSnap.exists()) {
      existingLbData = lbSnap.data();
    }
    if (eventSnap && eventSnap.exists()) {
      const evData = eventSnap.data();
      if (Array.isArray(evData.ownedEventCoinIds)) {
        existingEventCoinIds = evData.ownedEventCoinIds
          .map(String)
          .filter((id) => EVENT_COIN_IDS.has(id));
      }
    }
  }

  // Enforce monotonic invariants against both cached baseline and live server document
  const baselineLifetime = Math.max(
    params.previous?.lifetimeEarnings ?? 0,
    Number(existingPlayerData?.lifetimeEarnings ?? 0),
    Number(existingLbData?.lifetimeEarnings ?? 0)
  );
  const baselineClicks = Math.max(
    params.previous?.totalClicks ?? 0,
    Math.floor(Number(existingPlayerData?.totalClicks ?? 0))
  );
  const baselineRebirths = Math.max(
    params.previous?.rebirthCount ?? 0,
    Math.floor(Number(existingPlayerData?.rebirthCount ?? 0))
  );

  if (params.previous || existingPlayerData || existingLbData) {
    clean.lifetimeEarnings = Math.max(clean.lifetimeEarnings, baselineLifetime);
    clean.runEarnings = Math.min(clean.lifetimeEarnings, Math.max(0, clean.runEarnings));
    clean.totalClicks = Math.max(clean.totalClicks, baselineClicks);
    clean.rebirthCount = Math.min(
      Math.max(clean.rebirthCount, baselineRebirths),
      Math.max(baselineRebirths, Math.min(MAX_REBIRTH_LEVEL, baselineRebirths + 1))
    );

    const serverUsername =
      typeof existingPlayerData?.username === 'string' && existingPlayerData.username.length >= 3
        ? existingPlayerData.username
        : params.previous?.username;

    // Strictly mirror server-authoritative premium entitlements from existingPlayerData
    const serverHasDoubleMoney = existingPlayerData?.hasDoubleMoney === true;
    const serverPremiumPurchases = Array.isArray(existingPlayerData?.premiumPurchases)
      ? Array.from(
          new Set(
            existingPlayerData.premiumPurchases
              .map(String)
              .filter((id) => id.length > 0 && id.length <= 40)
          )
        ).slice(0, 10)
      : [];
    const serverOwnedCoins = Array.isArray(existingPlayerData?.ownedCoinIds)
      ? existingPlayerData.ownedCoinIds.map(String)
      : [];
    const serverProtectedCoins = Array.from(
      new Set([
        ...serverOwnedCoins.filter(
          (id) => PREMIUM_COIN_ID_SET.has(id) || EVENT_COIN_IDS.has(id)
        ),
        ...existingEventCoinIds,
      ])
    );

    clean.hasDoubleMoney = serverHasDoubleMoney;
    clean.premiumPurchases = serverPremiumPurchases;
    for (const pCoinId of serverProtectedCoins) {
      if (!clean.ownedCoinIds.includes(pCoinId) && clean.ownedCoinIds.length < 30) {
        clean.ownedCoinIds.push(pCoinId);
      }
    }
    if (
      (PREMIUM_COIN_ID_SET.has(params.next.equippedCoinId) ||
        EVENT_COIN_IDS.has(params.next.equippedCoinId)) &&
      clean.ownedCoinIds.includes(params.next.equippedCoinId)
    ) {
      clean.equippedCoinId = params.next.equippedCoinId;
    }

    if (serverUsername) {
      if (serverUsername.toLowerCase() === VERIFIED_OWNER_USERNAME && !ownerSession) {
        throw new Error('Reserved owner username cannot be synced from a non-owner session.');
      }
      // Keep server username unless verified owner is normalizing legacy mixed-case junior_owner
      if (ownerSession && serverUsername.toLowerCase() === VERIFIED_OWNER_USERNAME) {
        clean.username = VERIFIED_OWNER_USERNAME;
        clean.isVerifiedOwner = true;
      } else {
        clean.username = serverUsername;
        clean.isVerifiedOwner = false;
      }
    }
  }

  const baselineForValidation = params.previous
    ? {
        ...params.previous,
        lifetimeEarnings: Math.max(
          params.previous.lifetimeEarnings,
          Number(existingPlayerData?.lifetimeEarnings ?? 0),
          Number(existingLbData?.lifetimeEarnings ?? 0)
        ),
      }
    : null;
  const receipt = await validateProgressOnServer(baselineForValidation, clean);
  if (!receipt.accepted) {
    throw new Error(receipt.reason || 'Progress failed server validation.');
  }

  const safeTempBoost = normalizeTempBoostMultiplier(params.tempBoostMultiplier);
  const currentMps = getEffectiveMps(clean, safeEventMult, safeTempBoost);
  const existingMaxLifetime = Math.max(
    Number(existingPlayerData?.maxLifetimeEarnings ?? 0),
    Number(existingPlayerData?.lifetimeEarnings ?? 0),
    Number(existingPlayerData?.balance ?? 0),
    Number(existingLbData?.maxLifetimeEarnings ?? 0),
    Number(existingLbData?.lifetimeEarnings ?? 0)
  );
  clean.maxLifetimeEarnings = Math.max(
    clean.maxLifetimeEarnings,
    clean.lifetimeEarnings,
    clean.balance,
    existingMaxLifetime
  );

  const batch = writeBatch(db);

  if (effectiveIsNew) {
    let finalUsername: string;
    if (ownerSession) {
      finalUsername = VERIFIED_OWNER_USERNAME;
      clean.isVerifiedOwner = true;
    } else {
      const candidateLower = clean.username.toLowerCase();
      const safeBase =
        !clean.username ||
        candidateLower === VERIFIED_OWNER_USERNAME ||
        candidateLower === 'guestplayer' ||
        candidateLower === 'loading' ||
        candidateLower === 'coinplayer'
          ? buildDefaultUsernameForAccount(
              { uid, displayName: user.displayName, email: user.email },
              false
            )
          : clean.username;
      const chosenKey = safeBase.toLowerCase();
      finalUsername = safeBase;
      try {
        const existingName = await getDoc(doc(db, 'usernames', chosenKey));
        if (existingName.exists() && existingName.data().ownerId !== uid) {
          finalUsername = sanitizeUsername(`${safeBase.slice(0, 14)}_${uid.slice(0, 4)}`);
        }
      } catch {
        finalUsername = sanitizeUsername(`Player_${uid.slice(0, 8)}`);
      }
      clean.isVerifiedOwner = false;
    }
    clean.username = finalUsername;

    const finalKey = finalUsername.toLowerCase();
    const existingClaim = await getDoc(doc(db, 'usernames', finalKey)).catch(() => null);
    if (!existingClaim || !existingClaim.exists()) {
      batch.set(doc(db, 'usernames', finalKey), {
        ownerId: uid,
        username: finalUsername,
        createdAt: serverTimestamp(),
      });
    }

    batch.set(playerRef, {
      ownerId: uid,
      username: clean.username,
      balance: clean.balance,
      lifetimeEarnings: clean.lifetimeEarnings,
      maxLifetimeEarnings: clean.maxLifetimeEarnings,
      moneyPerSecond: currentMps,
      runEarnings: clean.runEarnings,
      totalClicks: clean.totalClicks,
      clickUpgradeLevels: clean.clickUpgradeLevels,
      mpsUpgradeLevels: clean.mpsUpgradeLevels,
      ownedCoinIds: clean.ownedCoinIds,
      equippedCoinId: clean.equippedCoinId,
      claimedAchievementIds: clean.claimedAchievementIds,
      rebirthCount: clean.rebirthCount,
      loginStreak: clean.loginStreak,
      lastDailyClaimDate: clean.lastDailyClaimDate,
      isVerifiedOwner: clean.isVerifiedOwner,
      hasDoubleMoney: false,
      premiumPurchases: [],
      lastSavedAtMs: clean.lastSavedAtMs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(leaderboardRef, {
      userId: uid,
      username: clean.username,
      lifetimeEarnings: clean.lifetimeEarnings,
      maxLifetimeEarnings: clean.maxLifetimeEarnings,
      moneyPerSecond: currentMps,
      rebirthCount: clean.rebirthCount,
      equippedCoinId: clean.equippedCoinId,
      coinsOwned: clean.ownedCoinIds.length,
      isVerifiedOwner: clean.isVerifiedOwner,
      updatedAt: serverTimestamp(),
    });
  } else {
    const playerDiff: Record<string, unknown> = {};
    const prevPlayer = existingPlayerData;
    const isSameNumber = (a: unknown, b: number) =>
      typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) <= 0.00001;
    const isSameInt = (a: unknown, b: number) =>
      typeof a === 'number' && Number.isFinite(a) && Math.floor(a) === Math.floor(b);
    const isSameMap = (a: unknown, b: Record<string, number>) => {
      if (!a || typeof a !== 'object' || Array.isArray(a)) return Object.keys(b).length === 0;
      const rec = a as Record<string, unknown>;
      const recKeys = Object.keys(rec).filter((k) => Number(rec[k] || 0) > 0);
      const bKeys = Object.keys(b).filter((k) => (b[k] || 0) > 0);
      if (recKeys.length !== bKeys.length) return false;
      return bKeys.every((k) => Math.floor(Number(rec[k] || 0)) === Math.floor(b[k] || 0));
    };
    const isSameStringList = (a: unknown, b: string[]) => {
      if (!Array.isArray(a)) return false;
      if (a.length !== b.length) return false;
      for (let i = 0; i < b.length; i += 1) {
        if (String(a[i]) !== b[i]) return false;
      }
      return true;
    };

    if (!prevPlayer || String(prevPlayer.username || '') !== clean.username) {
      playerDiff.username = clean.username;
    }
    if (!prevPlayer || !isSameNumber(prevPlayer.balance, clean.balance)) {
      playerDiff.balance = clean.balance;
    }
    if (!prevPlayer || !isSameNumber(prevPlayer.lifetimeEarnings, clean.lifetimeEarnings)) {
      playerDiff.lifetimeEarnings = clean.lifetimeEarnings;
    }
    if (!prevPlayer || !isSameNumber(prevPlayer.maxLifetimeEarnings, clean.maxLifetimeEarnings)) {
      playerDiff.maxLifetimeEarnings = clean.maxLifetimeEarnings;
    }
    if (!prevPlayer || !isSameNumber(prevPlayer.moneyPerSecond, currentMps)) {
      playerDiff.moneyPerSecond = currentMps;
    }
    if (!prevPlayer || !isSameNumber(prevPlayer.runEarnings, clean.runEarnings)) {
      playerDiff.runEarnings = clean.runEarnings;
    }
    if (!prevPlayer || !isSameInt(prevPlayer.totalClicks, clean.totalClicks)) {
      playerDiff.totalClicks = clean.totalClicks;
    }
    if (!prevPlayer || !isSameMap(prevPlayer.clickUpgradeLevels, clean.clickUpgradeLevels)) {
      playerDiff.clickUpgradeLevels = clean.clickUpgradeLevels;
    }
    if (!prevPlayer || !isSameMap(prevPlayer.mpsUpgradeLevels, clean.mpsUpgradeLevels)) {
      playerDiff.mpsUpgradeLevels = clean.mpsUpgradeLevels;
    }
    if (!prevPlayer || !isSameStringList(prevPlayer.ownedCoinIds, clean.ownedCoinIds)) {
      playerDiff.ownedCoinIds = clean.ownedCoinIds;
    }
    if (!prevPlayer || String(prevPlayer.equippedCoinId || '') !== clean.equippedCoinId) {
      playerDiff.equippedCoinId = clean.equippedCoinId;
    }
    if (
      !prevPlayer ||
      !isSameStringList(prevPlayer.claimedAchievementIds, clean.claimedAchievementIds)
    ) {
      playerDiff.claimedAchievementIds = clean.claimedAchievementIds;
    }
    if (!prevPlayer || !isSameInt(prevPlayer.rebirthCount, clean.rebirthCount)) {
      playerDiff.rebirthCount = clean.rebirthCount;
    }
    if (!prevPlayer || !isSameInt(prevPlayer.loginStreak, clean.loginStreak)) {
      playerDiff.loginStreak = clean.loginStreak;
    }
    if (!prevPlayer || String(prevPlayer.lastDailyClaimDate || '') !== clean.lastDailyClaimDate) {
      playerDiff.lastDailyClaimDate = clean.lastDailyClaimDate;
    }
    if (!prevPlayer || (prevPlayer.isVerifiedOwner === true) !== clean.isVerifiedOwner) {
      playerDiff.isVerifiedOwner = clean.isVerifiedOwner;
    }
    if (!prevPlayer || (prevPlayer.hasDoubleMoney === true) !== (clean.hasDoubleMoney === true)) {
      playerDiff.hasDoubleMoney = clean.hasDoubleMoney === true;
    }
    if (
      !prevPlayer ||
      !isSameStringList(prevPlayer.premiumPurchases, clean.premiumPurchases || [])
    ) {
      playerDiff.premiumPurchases = clean.premiumPurchases || [];
    }

    const lbDiff: Record<string, unknown> = {};
    let needLbWrite = false;
    if (existingLbData) {
      if (String(existingLbData.username || '') !== clean.username) {
        lbDiff.username = clean.username;
      }
      if (!isSameNumber(existingLbData.lifetimeEarnings, clean.lifetimeEarnings)) {
        lbDiff.lifetimeEarnings = clean.lifetimeEarnings;
      }
      if (!isSameNumber(existingLbData.maxLifetimeEarnings, clean.maxLifetimeEarnings)) {
        lbDiff.maxLifetimeEarnings = clean.maxLifetimeEarnings;
      }
      if (!isSameNumber(existingLbData.moneyPerSecond, currentMps)) {
        lbDiff.moneyPerSecond = currentMps;
      }
      if (!isSameInt(existingLbData.rebirthCount, clean.rebirthCount)) {
        lbDiff.rebirthCount = clean.rebirthCount;
      }
      if (String(existingLbData.equippedCoinId || '') !== clean.equippedCoinId) {
        lbDiff.equippedCoinId = clean.equippedCoinId;
      }
      if (!isSameInt(existingLbData.coinsOwned, clean.ownedCoinIds.length)) {
        lbDiff.coinsOwned = clean.ownedCoinIds.length;
      }
      if ((existingLbData.isVerifiedOwner === true) !== clean.isVerifiedOwner) {
        lbDiff.isVerifiedOwner = clean.isVerifiedOwner;
      }
      needLbWrite = Object.keys(lbDiff).length > 0;
    } else {
      needLbWrite = true;
    }

    if (Object.keys(playerDiff).length === 0 && !needLbWrite) {
      return { saved: clean, receipt };
    }

    playerDiff.lastSavedAtMs = clean.lastSavedAtMs;
    playerDiff.updatedAt = serverTimestamp();
    batch.update(playerRef, playerDiff);

    if (needLbWrite) {
      if (existingLbData) {
        lbDiff.updatedAt = serverTimestamp();
        batch.update(leaderboardRef, lbDiff);
      } else {
        batch.set(leaderboardRef, {
          userId: uid,
          username: clean.username,
          lifetimeEarnings: clean.lifetimeEarnings,
          maxLifetimeEarnings: clean.maxLifetimeEarnings,
          moneyPerSecond: currentMps,
          rebirthCount: clean.rebirthCount,
          equippedCoinId: clean.equippedCoinId,
          coinsOwned: clean.ownedCoinIds.length,
          isVerifiedOwner: clean.isVerifiedOwner,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    console.error('Firestore batch diagnostic:', {
      source: 'syncPlayerAndLeaderboard',
      mode: effectiveIsNew ? 'create' : 'update',
      hasExistingPlayer: Boolean(existingPlayerData),
      hasExistingLb: Boolean(existingLbData),
      ownerSession,
      usernameMatches: existingPlayerData ? existingPlayerData.username === clean.username : true,
      serverIsVerifiedOwner: existingPlayerData?.isVerifiedOwner ?? null,
      nextIsVerifiedOwner: clean.isVerifiedOwner,
      lifetimeGtePlayer: clean.lifetimeEarnings >= Number(existingPlayerData?.lifetimeEarnings ?? 0),
      lifetimeGteLb: clean.lifetimeEarnings >= Number(existingLbData?.lifetimeEarnings ?? 0),
      clicksGtePlayer: clean.totalClicks >= Number(existingPlayerData?.totalClicks ?? 0),
      rebirthDiff: existingPlayerData
        ? clean.rebirthCount - Number(existingPlayerData.rebirthCount ?? 0)
        : 0,
      extraPlayerKeys: existingPlayerData
        ? Object.keys(existingPlayerData).filter(
            (k) =>
              ![
                'ownerId',
                'username',
                'balance',
                'lifetimeEarnings',
                'maxLifetimeEarnings',
                'moneyPerSecond',
                'runEarnings',
                'totalClicks',
                'clickUpgradeLevels',
                'mpsUpgradeLevels',
                'ownedCoinIds',
                'equippedCoinId',
                'claimedAchievementIds',
                'rebirthCount',
                'loginStreak',
                'lastDailyClaimDate',
                'isVerifiedOwner',
                'hasDoubleMoney',
                'premiumPurchases',
                'lastSavedAtMs',
                'createdAt',
                'updatedAt',
              ].includes(k)
          )
        : [],
    });
    handleFirestoreError(
      error,
      effectiveIsNew ? OperationType.CREATE : OperationType.UPDATE,
      `players/${uid}`
    );
  }

  return { saved: clean, receipt };
}

export interface SaveProgressToServerResponse {
  ok: boolean;
  code?: string;
  reason?: string;
  noop?: boolean;
  deduplicated?: boolean;
  mergedFromServer?: boolean;
  saved?: PlayerSaveData;
  moneyPerSecond?: number;
  serverTimeMs?: number;
}

export async function saveProgressToServer(params: {
  saveTxId: string;
  next: PlayerSaveData;
  base: PlayerSaveData | null;
  cachedToken?: string | null;
  keepalive?: boolean;
}): Promise<SaveProgressToServerResponse> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    return {
      ok: false,
      code: 'unauthenticated',
      reason: 'Please sign in to save progress.',
    };
  }
  if (params.next.ownerId && params.next.ownerId !== user.uid) {
    return {
      ok: false,
      code: 'uid_mismatch',
      reason: 'Account identity mismatch on save.',
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      code: 'offline',
      reason: 'Offline — changes waiting to sync',
    };
  }

  let token = params.keepalive ? params.cachedToken ?? null : null;
  if (!token) {
    try {
      token = await user.getIdToken();
    } catch {
      token = params.cachedToken ?? null;
    }
  }
  if (!token) {
    return {
      ok: false,
      code: 'unauthenticated',
      reason: 'Session token unavailable.',
    };
  }

  const pickSnapshot = (s: PlayerSaveData) => ({
    balance: s.balance,
    lifetimeEarnings: s.lifetimeEarnings,
    maxLifetimeEarnings: s.maxLifetimeEarnings,
    runEarnings: s.runEarnings,
    totalClicks: s.totalClicks,
    clickUpgradeLevels: s.clickUpgradeLevels,
    mpsUpgradeLevels: s.mpsUpgradeLevels,
    ownedCoinIds: s.ownedCoinIds,
    equippedCoinId: s.equippedCoinId,
    claimedAchievementIds: s.claimedAchievementIds,
    rebirthCount: s.rebirthCount,
    loginStreak: s.loginStreak,
    lastDailyClaimDate: s.lastDailyClaimDate,
    hasDoubleMoney: s.hasDoubleMoney === true,
    lastSavedAtMs: s.lastSavedAtMs,
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchWithTimeout(
        resolveApiUrl('/api/save-progress'),
        {
          method: 'POST',
          keepalive: params.keepalive === true,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            saveTxId: params.saveTxId,
            ownerId: user.uid,
            next: pickSnapshot(params.next),
            base: params.base && params.base.ownerId === user.uid ? pickSnapshot(params.base) : null,
          }),
        },
        12_000
      );
      const data = (await res.json().catch(() => ({}))) as SaveProgressToServerResponse;
      if (res.status === 401 && !params.keepalive && attempt === 0) {
        try {
          token = await user.getIdToken(true);
          continue;
        } catch {
          // ignore
        }
      }
      if (!res.ok || !data.ok) {
        return {
          ok: false,
          code: data.code || `http_${res.status}`,
          reason: data.reason || 'Save failed — retrying...',
        };
      }
      return data;
    } catch (err) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          ok: false,
          code: 'offline',
          reason: 'Offline — changes waiting to sync',
        };
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        code: isAbort ? 'timeout' : 'network_error',
        reason: isAbort ? 'Save timed out — retrying...' : 'Save failed — retrying...',
      };
    }
  }
  return {
    ok: false,
    code: 'unauthenticated',
    reason: 'Authentication failed.',
  };
}

export async function updateUsernameAtomic(params: {
  currentSave: PlayerSaveData;
  newUsername: string;
  isServerVerifiedOwner?: boolean;
}): Promise<PlayerSaveData> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to change your username.');
  if (params.currentSave.ownerId !== user.uid) {
    throw new Error('Account identity mismatch: please reload your account.');
  }
  const trimmed = params.newUsername.trim();
  if (!isValidUsernameFormat(trimmed)) {
    throw new Error('Username must be 3-20 letters, numbers, or underscores.');
  }

  const uid = user.uid;
  const playerRef = doc(db, 'players', uid);
  const leaderboardRef = doc(db, 'leaderboard', uid);
  const [playerSnap, lbSnap] = await Promise.all([
    getDoc(playerRef),
    getDoc(leaderboardRef).catch(() => null),
  ]);

  if (!playerSnap.exists()) {
    throw new Error('Your cloud save is still initializing. Please try Sync Now first.');
  }

  const serverPlayer = playerSnap.data();
  const serverUsername = String(serverPlayer.username || params.currentSave.username);
  const serverIsVerifiedOwner = serverPlayer.isVerifiedOwner === true;
  const oldKey = serverUsername.toLowerCase();
  const newKey = trimmed.toLowerCase();
  const ownerSession =
    params.isServerVerifiedOwner === true && isVerifiedOwnerSession(user);

  if (serverIsVerifiedOwner && trimmed !== VERIFIED_OWNER_USERNAME) {
    throw new Error('The verified owner username junior_owner is permanent.');
  }

  if (newKey === VERIFIED_OWNER_USERNAME && (!ownerSession || trimmed !== VERIFIED_OWNER_USERNAME)) {
    throw new Error('That username is reserved for the verified owner.');
  }

  const nextIsVerifiedOwner = ownerSession && trimmed === VERIFIED_OWNER_USERNAME;

  if (serverUsername === trimmed && serverIsVerifiedOwner === nextIsVerifiedOwner) {
    return {
      ...params.currentSave,
      username: serverUsername,
      isVerifiedOwner: serverIsVerifiedOwner,
    };
  }

  const newClaimSnap = await getDoc(doc(db, 'usernames', newKey));
  if (newClaimSnap.exists() && newClaimSnap.data().ownerId !== uid) {
    throw new Error('That username is already taken.');
  }

  const serverLifetime = Math.max(0, Number(serverPlayer.lifetimeEarnings || 0));
  const serverMaxLifetime = Math.max(serverLifetime, Number(serverPlayer.maxLifetimeEarnings || serverLifetime));
  const serverMps = Math.max(0, Number(serverPlayer.moneyPerSecond || 0));
  const serverRebirths = Math.max(0, Math.floor(Number(serverPlayer.rebirthCount || 0)));
  const serverEquipped = String(serverPlayer.equippedCoinId || 'bronze_starter');
  const serverCoinsOwned = Array.isArray(serverPlayer.ownedCoinIds)
    ? Math.max(1, Math.min(30, serverPlayer.ownedCoinIds.length))
    : 1;

  const emailLower = (user.email || '').trim().toLowerCase();
  let emailHash = '';
  if (emailLower && globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(emailLower)
    );
    emailHash = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  const accountRef = doc(db, 'accounts', uid);
  const emailRegRef = emailHash ? doc(db, 'emailRegistry', emailHash) : null;
  const [accountSnap, emailRegSnap] = await Promise.all([
    getDoc(accountRef).catch(() => null),
    emailRegRef ? getDoc(emailRegRef).catch(() => null) : Promise.resolve(null),
  ]);

  const batch = writeBatch(db);
  // Only create the username reservation if it does not already exist (updates are disallowed by rules)
  if (!newClaimSnap.exists()) {
    batch.set(doc(db, 'usernames', newKey), {
      ownerId: uid,
      username: trimmed,
      createdAt: serverTimestamp(),
    });
  }

  if (oldKey !== newKey && /^[a-z0-9_]{3,20}$/.test(oldKey) && oldKey !== VERIFIED_OWNER_USERNAME) {
    const oldClaimSnap = await getDoc(doc(db, 'usernames', oldKey)).catch(() => null);
    if (oldClaimSnap && oldClaimSnap.exists() && oldClaimSnap.data().ownerId === uid) {
      batch.delete(doc(db, 'usernames', oldKey));
    }
  }

  batch.update(playerRef, {
    username: trimmed,
    isVerifiedOwner: nextIsVerifiedOwner,
    updatedAt: serverTimestamp(),
  });

  if (lbSnap && lbSnap.exists()) {
    batch.update(leaderboardRef, {
      username: trimmed,
      lifetimeEarnings: serverLifetime,
      maxLifetimeEarnings: serverMaxLifetime,
      moneyPerSecond: serverMps,
      rebirthCount: serverRebirths,
      equippedCoinId: serverEquipped,
      coinsOwned: serverCoinsOwned,
      isVerifiedOwner: nextIsVerifiedOwner,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(leaderboardRef, {
      userId: uid,
      username: trimmed,
      lifetimeEarnings: serverLifetime,
      maxLifetimeEarnings: serverMaxLifetime,
      moneyPerSecond: serverMps,
      rebirthCount: serverRebirths,
      equippedCoinId: serverEquipped,
      coinsOwned: serverCoinsOwned,
      isVerifiedOwner: nextIsVerifiedOwner,
      updatedAt: serverTimestamp(),
    });
  }

  if (accountSnap && accountSnap.exists()) {
    batch.update(accountRef, {
      username: trimmed,
      isVerifiedOwner: nextIsVerifiedOwner,
      updatedAt: serverTimestamp(),
    });
  }

  if (emailRegRef && emailRegSnap && emailRegSnap.exists() && emailRegSnap.data().uid === uid) {
    batch.update(emailRegRef, {
      uid,
      emailHash,
      username: trimmed,
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    console.error('Firestore batch diagnostic:', {
      source: 'updateUsernameAtomic',
      hasExistingLb: Boolean(lbSnap && lbSnap.exists()),
      ownerSession,
      oldUsernameMatches: oldKey === newKey,
      serverIsVerifiedOwner,
      nextIsVerifiedOwner,
      lifetimeGteLb: lbSnap && lbSnap.exists()
        ? serverLifetime >= Number(lbSnap.data().lifetimeEarnings || 0)
        : true,
    });
    handleFirestoreError(error, OperationType.UPDATE, `players/${uid}`);
  }

  return {
    ...params.currentSave,
    username: trimmed,
    isVerifiedOwner: nextIsVerifiedOwner,
  };
}

export async function checkLeaderboardOutOfSync(
  save: PlayerSaveData,
  eventMultiplier = 1,
  tempBoostMultiplier: TempBoostMultiplier = 1
): Promise<boolean> {
  if (!save.ownerId) return false;
  try {
    const lbSnap = await getDoc(doc(db, 'leaderboard', save.ownerId));
    if (!lbSnap.exists()) return true;
    const d = lbSnap.data();
    const expectedMps = getEffectiveMps(save, eventMultiplier, tempBoostMultiplier);
    const expectedMax = Math.max(
      Number(save.maxLifetimeEarnings || 0),
      Number(save.lifetimeEarnings || 0),
      Number(save.balance || 0)
    );
    if (d.maxLifetimeEarnings === undefined || d.moneyPerSecond === undefined) {
      return true;
    }
    if (Math.abs(Number(d.lifetimeEarnings || 0) - save.lifetimeEarnings) > 0.01) {
      return true;
    }
    if (Math.abs(Number(d.maxLifetimeEarnings || 0) - expectedMax) > 0.01) {
      return true;
    }
    if (Math.abs(Number(d.moneyPerSecond || 0) - expectedMps) > 0.01) {
      return true;
    }
    if (Number(d.rebirthCount || 0) !== save.rebirthCount) {
      return true;
    }
    if (String(d.equippedCoinId || '') !== save.equippedCoinId) {
      return true;
    }
    if (Number(d.coinsOwned || 0) !== save.ownedCoinIds.length) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export type LeaderboardSortCategory = 'maxLifetimeEarnings' | 'moneyPerSecond' | 'rebirthCount';

export function rankLeaderboardEntries(
  entries: LeaderboardEntry[],
  category: LeaderboardSortCategory,
  currentUid?: string
): {
  topEntries: LeaderboardEntry[];
  playerRank: number | null;
  playerEntry: LeaderboardEntry | null;
  totalPlayers: number;
} {
  const deduped = new Map<string, LeaderboardEntry>();
  for (const entry of entries) {
    if (!isGenuineRegisteredLeaderboardEntry(entry)) continue;
    const prev = deduped.get(entry.userId);
    if (!prev || (entry.updatedAtMs || 0) >= (prev.updatedAtMs || 0)) {
      deduped.set(entry.userId, entry);
    }
  }
  const sorted = Array.from(deduped.values());
  sorted.sort((a, b) => {
    if (category === 'moneyPerSecond') {
      const aMps = Number.isFinite(a.moneyPerSecond) ? Math.max(0, a.moneyPerSecond) : 0;
      const bMps = Number.isFinite(b.moneyPerSecond) ? Math.max(0, b.moneyPerSecond) : 0;
      const diff = bMps - aMps;
      if (diff !== 0) return diff;
      const bNet = Math.max(Number(b.maxLifetimeEarnings || 0), Number(b.lifetimeEarnings || 0));
      const aNet = Math.max(Number(a.maxLifetimeEarnings || 0), Number(a.lifetimeEarnings || 0));
      if (bNet !== aNet) return bNet - aNet;
      return a.username.localeCompare(b.username);
    }
    if (category === 'rebirthCount') {
      const aReb = Number.isFinite(a.rebirthCount) ? Math.max(0, a.rebirthCount) : 0;
      const bReb = Number.isFinite(b.rebirthCount) ? Math.max(0, b.rebirthCount) : 0;
      const diff = bReb - aReb;
      if (diff !== 0) return diff;
      const bNet = Math.max(Number(b.maxLifetimeEarnings || 0), Number(b.lifetimeEarnings || 0));
      const aNet = Math.max(Number(a.maxLifetimeEarnings || 0), Number(a.lifetimeEarnings || 0));
      if (bNet !== aNet) return bNet - aNet;
      return a.username.localeCompare(b.username);
    }
    const bNet = Math.max(Number(b.maxLifetimeEarnings || 0), Number(b.lifetimeEarnings || 0));
    const aNet = Math.max(Number(a.maxLifetimeEarnings || 0), Number(a.lifetimeEarnings || 0));
    const diff = bNet - aNet;
    if (diff !== 0) return diff;
    const rebDiff = (Number(b.rebirthCount) || 0) - (Number(a.rebirthCount) || 0);
    if (rebDiff !== 0) return rebDiff;
    return a.username.localeCompare(b.username);
  });

  const totalPlayers = sorted.length;
  const topEntries = sorted.slice(0, 100);
  let playerRank: number | null = null;
  let playerEntry: LeaderboardEntry | null = null;
  if (currentUid) {
    const pIdx = sorted.findIndex((e) => e.userId === currentUid);
    if (pIdx >= 0) {
      playerRank = pIdx + 1;
      playerEntry = sorted[pIdx];
    }
  }
  return { topEntries, playerRank, playerEntry, totalPlayers };
}

export async function fetchGlobalLeaderboard(
  currentUid?: string,
  category: LeaderboardSortCategory = 'maxLifetimeEarnings'
): Promise<{
  allEntries: LeaderboardEntry[];
  topEntries: LeaderboardEntry[];
  playerRank: number | null;
  playerEntry: LeaderboardEntry | null;
  totalPlayers: number;
}> {
  const path = 'leaderboard';
  try {
    const snap = await getDocs(collection(db, path));
    const parseEntry = (docId: string, d: Record<string, unknown>): LeaderboardEntry => {
      const lifetime = Number(d.lifetimeEarnings || 0);
      const rawMax = Number(d.maxLifetimeEarnings ?? lifetime);
      const maxLife = Math.max(
        Number.isFinite(rawMax) ? rawMax : 0,
        Number.isFinite(lifetime) ? lifetime : 0
      );
      const mps =
        typeof d.moneyPerSecond === 'number' && Number.isFinite(d.moneyPerSecond)
          ? Math.max(0, d.moneyPerSecond)
          : 0;
      const rebirths = Math.max(0, Math.floor(Number(d.rebirthCount || 0)));
      const equippedCoin = String(d.equippedCoinId || 'bronze_starter');

      return {
        userId: String(d.userId || docId),
        username: String(d.username || ''),
        lifetimeEarnings: Number.isFinite(lifetime) ? Math.max(0, lifetime) : 0,
        maxLifetimeEarnings: maxLife,
        moneyPerSecond: mps,
        rebirthCount: rebirths,
        equippedCoinId: equippedCoin,
        coinsOwned: Math.max(1, Math.floor(Number(d.coinsOwned || 1))),
        isVerifiedOwner: d.isVerifiedOwner === true,
        updatedAtMs: toMs(d.updatedAt, Date.now()),
      };
    };

    const validEntries: LeaderboardEntry[] = snap.docs
      .map((docSnap) => parseEntry(docSnap.id, docSnap.data()))
      .filter((e) => isGenuineRegisteredLeaderboardEntry(e));

    const validSelfUid =
      currentUid && auth.currentUser && !auth.currentUser.isAnonymous && auth.currentUser.uid === currentUid
        ? currentUid
        : undefined;

    if (validSelfUid && !validEntries.some((e) => e.userId === validSelfUid)) {
      const selfSnap = await getDoc(doc(db, path, validSelfUid)).catch(() => null);
      if (selfSnap && selfSnap.exists()) {
        const candidate = parseEntry(selfSnap.id, selfSnap.data());
        if (isGenuineRegisteredLeaderboardEntry(candidate)) {
          validEntries.push(candidate);
        }
      }
    }

    const ranked = rankLeaderboardEntries(validEntries, category, validSelfUid);
    return {
      allEntries: validEntries,
      ...ranked,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface EquipCoinResponse {
  ok: boolean;
  code?: string;
  reason?: string;
  equippedCoinId?: string;
  ownedCoinIds?: string[];
  moneyPerSecond?: number;
  multiplier?: number;
  reconciledFromEvent?: boolean;
  serverTimeMs?: number;
}

export async function equipCoinOnServer(coinId: string): Promise<EquipCoinResponse> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    return { ok: false, reason: 'Please sign in to equip coins.' };
  }
  let token: string | null = null;
  try {
    token = await user.getIdToken();
  } catch {
    return { ok: false, reason: 'Could not verify your session. Please sign in again.' };
  }
  if (!token) {
    return { ok: false, reason: 'Could not verify your session. Please sign in again.' };
  }
  try {
    const res = await fetchWithTimeout(
      resolveApiUrl('/api/coins/equip'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ coinId }),
      },
      12_000
    );
    const data = (await res.json().catch(() => ({}))) as EquipCoinResponse;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        code: data.code,
        reason: data.reason || `Could not equip coin (error ${res.status}).`,
      };
    }
    return data;
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: isAbort ? 'timeout' : 'network_error',
      reason: isAbort
        ? 'Equip request timed out. Please try again.'
        : 'Network error while equipping coin. Please check your connection and try again.',
    };
  }
}

export interface RebirthResponse {
  ok: boolean;
  code?: string;
  reason?: string;
  rebirthCount?: number;
  rebirthMultiplier?: number;
  isMaxRebirth?: boolean;
  balance?: number;
  runEarnings?: number;
  clickUpgradeLevels?: Record<string, number>;
  mpsUpgradeLevels?: Record<string, number>;
  moneyPerSecond?: number;
  maxLifetimeEarnings?: number;
  requiredMoney?: number;
  currentBalance?: number;
  serverTimeMs?: number;
}

export async function performRebirthOnServer(
  expectedCurrentRebirthCount: number
): Promise<RebirthResponse> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    return { ok: false, reason: 'Please sign in to rebirth.' };
  }
  let token: string | null = null;
  try {
    token = await user.getIdToken();
  } catch {
    return { ok: false, reason: 'Could not verify your session. Please sign in again.' };
  }
  if (!token) {
    return { ok: false, reason: 'Could not verify your session. Please sign in again.' };
  }
  try {
    const res = await fetchWithTimeout(
      resolveApiUrl('/api/rebirth'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ expectedCurrentRebirthCount }),
      },
      15_000
    );
    const data = (await res.json().catch(() => ({}))) as RebirthResponse;
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        code: data.code,
        reason: data.reason || `Rebirth failed (error ${res.status}).`,
        rebirthCount: data.rebirthCount,
        rebirthMultiplier: data.rebirthMultiplier,
        requiredMoney: data.requiredMoney,
        currentBalance: data.currentBalance,
      };
    }
    return data;
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: isAbort ? 'timeout' : 'network_error',
      reason: isAbort
        ? 'Rebirth request timed out. No progress was lost — please try again.'
        : 'Network error while processing rebirth. No progress was lost.',
    };
  }
}


