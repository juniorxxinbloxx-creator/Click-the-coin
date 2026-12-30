import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import {
  COINS,
  DEFAULT_GAME_CONFIG,
  getEffectiveMps,
  PREMIUM_COIN_IDS,
  UPGRADES,
} from '../game/economy';
import { resolveApiUrl } from './apiConfig';
import type {
  AdminGrantItemType,
  AdminGrantRecord,
  AdminLogRecord,
  AnnouncementRecord,
  BanRecord,
  GameConfig,
  PaymentStatusResponse,
  PlayerSaveData,
  PremiumOrderRecord,
  PremiumProductId,
} from '../game/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  isGenuineRegisteredLeaderboardEntry,
  VERIFIED_OWNER_USERNAME,
} from './cloudSync';

function toMs(value: unknown, fallback = Date.now()): number {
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

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.slice(0, 64);
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in required.');
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

// ---------------------------------------------------------------------------
// Public / Player-safe reads
// ---------------------------------------------------------------------------

export async function fetchPaymentStatus(): Promise<PaymentStatusResponse> {
  try {
    const res = await fetch(resolveApiUrl('/api/payments/status'));
    if (!res.ok) throw new Error('Payment status unavailable.');
    return (await res.json()) as PaymentStatusResponse;
  } catch {
    return {
      provider: 'Pata Payments',
      integrationMode: 'widget',
      widgetScriptUrl: 'https://pay.pata.co.bw/widget.js',
      enabled: false,
      configured: false,
      mode: 'disabled',
      message:
        'Live payments are currently disabled pending parent/guardian merchant ID, server verification endpoints, and secret credentials.',
    };
  }
}

export async function preparePataWidgetCheckout(
  productId: PremiumProductId,
  username: string
): Promise<{
  ok: boolean;
  session?: import('../game/types').PreparedWidgetCheckout;
  reason?: string;
  missingEnvVars?: string[];
}> {
  const headers = await getBearerHeaders();
  const res = await fetch(resolveApiUrl('/api/payments/pata/prepare-widget'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ productId, username }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reason?: string;
    missingEnvVars?: string[];
    reference?: string;
    transactionId?: string;
    merchantId?: string;
    widgetScriptUrl?: string;
    productId?: PremiumProductId;
    productName?: string;
    amount?: number;
    currency?: 'USD';
    record?: import('../game/types').PaymentRecordView;
  };
  if (
    res.ok &&
    data.ok === true &&
    data.reference &&
    data.merchantId &&
    data.widgetScriptUrl &&
    data.record
  ) {
    return {
      ok: true,
      session: {
        reference: data.reference,
        transactionId: data.transactionId || data.record.transactionId,
        merchantId: data.merchantId,
        widgetScriptUrl: data.widgetScriptUrl,
        productId: data.productId || productId,
        productName: data.productName || data.record.productName,
        amount: data.amount ?? data.record.amount,
        currency: 'USD',
        record: data.record,
      },
    };
  }
  return {
    ok: false,
    missingEnvVars: data.missingEnvVars,
    reason:
      data.reason ||
      'Live payments are currently disabled pending parent/guardian merchant configuration.',
  };
}

export async function requestPataCheckout(
  productId: PremiumProductId,
  username: string
): Promise<{
  ok: boolean;
  reason?: string;
  checkoutUrl?: string;
  reference?: string;
  missingEnvVars?: string[];
}> {
  const headers = await getBearerHeaders();
  const res = await fetch(resolveApiUrl('/api/payments/pata/create-checkout'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ productId, username }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    reason?: string;
    checkoutUrl?: string;
    reference?: string;
    missingEnvVars?: string[];
  };
  return {
    ok: res.ok && data.ok === true,
    checkoutUrl: data.checkoutUrl,
    reference: data.reference,
    missingEnvVars: data.missingEnvVars,
    reason:
      data.reason ||
      'Live payments are currently disabled pending parent/guardian merchant approval.',
  };
}

export async function verifyPataPaymentOnServer(reference: string): Promise<{
  ok: boolean;
  record?: import('../game/types').PaymentRecordView;
  reason?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch(resolveApiUrl(`/api/payments/pata/verify/${encodeURIComponent(reference)}`), {
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    record?: import('../game/types').PaymentRecordView;
    reason?: string;
  };
  return {
    ok: res.ok && data.ok === true,
    record: data.record,
    reason: data.reason || 'Could not verify payment status.',
  };
}

export async function fetchMyPaymentRecords(): Promise<import('../game/types').PaymentRecordView[]> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(resolveApiUrl('/api/payments/records'), { headers });
    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      records?: import('../game/types').PaymentRecordView[];
    };
    return Array.isArray(data.records) ? data.records : [];
  } catch {
    return [];
  }
}

export async function fetchMyBanStatus(uid: string): Promise<BanRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'bans', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    const record: BanRecord = {
      userId: String(d.userId || uid),
      username: String(d.username || 'Player'),
      reason: String(d.reason || 'Policy violation'),
      durationLabel: String(d.durationLabel || 'Permanent'),
      expiresAtMs: Number(d.expiresAtMs || 0),
      isActive: d.isActive === true,
      bannedByUid: String(d.bannedByUid || ''),
      bannedByUsername: String(d.bannedByUsername || 'Owner'),
      createdAtMs: toMs(d.createdAt),
      updatedAtMs: toMs(d.updatedAt),
    };
    if (!record.isActive) return null;
    if (record.expiresAtMs > 0 && record.expiresAtMs <= Date.now()) return null;
    return record;
  } catch {
    return null;
  }
}

export async function fetchActiveAnnouncements(): Promise<AnnouncementRecord[]> {
  if (!auth.currentUser || auth.currentUser.isAnonymous) {
    return [];
  }
  try {
    const q = query(
      collection(db, 'announcements'),
      where('isActive', '==', true),
      orderBy('createdAt', 'desc'),
      limit(5)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        title: String(d.title || ''),
        message: String(d.message || ''),
        category: (d.category as AnnouncementRecord['category']) || 'notice',
        isActive: d.isActive === true,
        createdByUid: String(d.createdByUid || ''),
        createdByUsername: String(d.createdByUsername || 'Owner'),
        createdAtMs: toMs(d.createdAt),
      };
    });
  } catch {
    return [];
  }
}

export async function fetchGameConfig(): Promise<GameConfig> {
  try {
    const snap = await getDoc(doc(db, 'gameConfig', 'global'));
    if (!snap.exists()) return DEFAULT_GAME_CONFIG;
    const d = snap.data();
    return {
      maintenanceMode: d.maintenanceMode === true,
      shopEnabled: d.shopEnabled !== false,
      leaderboardEnabled: d.leaderboardEnabled !== false,
      dailyRewardsEnabled: d.dailyRewardsEnabled !== false,
      eventActive: d.eventActive === true,
      eventName: String(d.eventName || 'Special Event'),
      eventMultiplier: Math.max(1, Math.min(10, Number(d.eventMultiplier || 1))),
      dailyRewardMultiplier: Math.max(0.5, Math.min(10, Number(d.dailyRewardMultiplier || 1))),
      updatedByUid: String(d.updatedByUid || ''),
      updatedByUsername: String(d.updatedByUsername || ''),
      updatedAtMs: toMs(d.updatedAt, 0),
    };
  } catch {
    return DEFAULT_GAME_CONFIG;
  }
}

// ---------------------------------------------------------------------------
// Server-verified Admin Panel API checks
// ---------------------------------------------------------------------------

export async function fetchServerAuthSession(): Promise<{
  authenticated: boolean;
  uid: string | null;
  email: string | null;
  emailHash: string | null;
  emailVerified: boolean;
  signInProvider: string | null;
  isOwner: boolean;
}> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(resolveApiUrl('/api/auth/session'), { headers });
    if (!res.ok) {
      return {
        authenticated: false,
        uid: null,
        email: null,
        emailHash: null,
        emailVerified: false,
        signInProvider: null,
        isOwner: false,
      };
    }
    const data = (await res.json().catch(() => ({}))) as {
      authenticated?: boolean;
      uid?: string | null;
      email?: string | null;
      emailHash?: string | null;
      emailVerified?: boolean;
      signInProvider?: string | null;
      isOwner?: boolean;
    };
    return {
      authenticated: data.authenticated === true,
      uid: typeof data.uid === 'string' ? data.uid : null,
      email: typeof data.email === 'string' ? data.email : null,
      emailHash: typeof data.emailHash === 'string' ? data.emailHash : null,
      emailVerified: data.emailVerified === true,
      signInProvider: typeof data.signInProvider === 'string' ? data.signInProvider : null,
      isOwner: data.isOwner === true,
    };
  } catch {
    return {
      authenticated: false,
      uid: null,
      email: null,
      emailHash: null,
      emailVerified: false,
      signInProvider: null,
      isOwner: false,
    };
  }
}

export async function validateRegistrationOnServer(username: string): Promise<{
  ok: boolean;
  reason?: string;
  emailHash?: string;
  isOwner?: boolean;
}> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(resolveApiUrl('/api/auth/validate-registration'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ username }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      reason?: string;
      emailHash?: string;
      isOwner?: boolean;
    };
    return {
      ok: res.ok && data.ok === true,
      reason: data.reason,
      emailHash: data.emailHash,
      isOwner: data.isOwner === true,
    };
  } catch {
    return { ok: false, reason: 'Could not reach authentication server to verify registration.' };
  }
}

export async function verifyAdminAccessOnServer(): Promise<{
  authorized: boolean;
  reason?: string;
}> {
  try {
    const headers = await getBearerHeaders();
    const res = await fetch(resolveApiUrl('/api/admin/verify'), { headers });
    const data = (await res.json().catch(() => ({}))) as {
      authorized?: boolean;
      reason?: string;
    };
    return {
      authorized: res.ok && data.authorized === true,
      reason: data.reason,
    };
  } catch {
    return { authorized: false, reason: 'Could not verify admin session on server.' };
  }
}

async function validateAdminActionOnServer(payload: {
  action: 'give' | 'ban' | 'unban' | 'announcement' | 'config';
  amount?: number;
  reason?: string;
}): Promise<void> {
  const headers = await getBearerHeaders();
  const res = await fetch(resolveApiUrl('/api/admin/validate-action'), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { reason?: string };
    throw new Error(data.reason || 'Admin action rejected by server.');
  }
}

// ---------------------------------------------------------------------------
// Admin Data Queries (strictly protected by isTrustedOwner() in firestore.rules)
// ---------------------------------------------------------------------------

export async function fetchAllPlayersAdmin(): Promise<PlayerSaveData[]> {
  try {
    const q = query(collection(db, 'players'), limit(200));
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          ownerId: String(d.ownerId || docSnap.id),
          username: String(d.username || 'Player'),
          balance: Number(d.balance || 0),
          lifetimeEarnings: Number(d.lifetimeEarnings || 0),
          maxLifetimeEarnings: Number(d.maxLifetimeEarnings || d.lifetimeEarnings || 0),
          runEarnings: Number(d.runEarnings || 0),
          totalClicks: Number(d.totalClicks || 0),
          clickUpgradeLevels: (d.clickUpgradeLevels as Record<string, number>) || {},
          mpsUpgradeLevels: (d.mpsUpgradeLevels as Record<string, number>) || {},
          ownedCoinIds: Array.isArray(d.ownedCoinIds)
            ? d.ownedCoinIds.map(String)
            : ['bronze_starter'],
          equippedCoinId: String(d.equippedCoinId || 'bronze_starter'),
          claimedAchievementIds: Array.isArray(d.claimedAchievementIds)
            ? d.claimedAchievementIds.map(String)
            : [],
          rebirthCount: Number(d.rebirthCount || 0),
          loginStreak: Number(d.loginStreak || 0),
          lastDailyClaimDate: String(d.lastDailyClaimDate || ''),
          isVerifiedOwner: d.isVerifiedOwner === true,
          hasDoubleMoney: d.hasDoubleMoney === true,
          premiumPurchases: Array.isArray(d.premiumPurchases)
            ? d.premiumPurchases.map(String)
            : [],
          lastSavedAtMs: toMs(d.lastSavedAtMs),
          createdAtMs: toMs(d.createdAt),
        } satisfies PlayerSaveData;
      })
      .sort((a, b) => b.lifetimeEarnings - a.lifetimeEarnings);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'players');
  }
}

export async function findPlayerByUsernameAdmin(username: string): Promise<PlayerSaveData | null> {
  const key = username.trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(key)) return null;
  const claimSnap = await getDoc(doc(db, 'usernames', key)).catch(() => null);
  if (claimSnap && claimSnap.exists()) {
    const uid = String(claimSnap.data().ownerId || '');
    if (uid) {
      const playerSnap = await getDoc(doc(db, 'players', uid));
      if (playerSnap.exists()) {
        const d = playerSnap.data();
        return {
          ownerId: uid,
          username: String(d.username || username),
          balance: Number(d.balance || 0),
          lifetimeEarnings: Number(d.lifetimeEarnings || 0),
          maxLifetimeEarnings: Number(d.maxLifetimeEarnings || d.lifetimeEarnings || 0),
          runEarnings: Number(d.runEarnings || 0),
          totalClicks: Number(d.totalClicks || 0),
          clickUpgradeLevels: (d.clickUpgradeLevels as Record<string, number>) || {},
          mpsUpgradeLevels: (d.mpsUpgradeLevels as Record<string, number>) || {},
          ownedCoinIds: Array.isArray(d.ownedCoinIds)
            ? d.ownedCoinIds.map(String)
            : ['bronze_starter'],
          equippedCoinId: String(d.equippedCoinId || 'bronze_starter'),
          claimedAchievementIds: Array.isArray(d.claimedAchievementIds)
            ? d.claimedAchievementIds.map(String)
            : [],
          rebirthCount: Number(d.rebirthCount || 0),
          loginStreak: Number(d.loginStreak || 0),
          lastDailyClaimDate: String(d.lastDailyClaimDate || ''),
          isVerifiedOwner: d.isVerifiedOwner === true,
          hasDoubleMoney: d.hasDoubleMoney === true,
          premiumPurchases: Array.isArray(d.premiumPurchases)
            ? d.premiumPurchases.map(String)
            : [],
          lastSavedAtMs: toMs(d.lastSavedAtMs),
          createdAtMs: toMs(d.createdAt),
        };
      }
    }
  }
  const allPlayers = await fetchAllPlayersAdmin();
  return allPlayers.find((p) => p.username.toLowerCase() === key) ?? null;
}

export async function fetchAllBansAdmin(): Promise<BanRecord[]> {
  try {
    const q = query(collection(db, 'bans'), orderBy('updatedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        userId: String(d.userId || docSnap.id),
        username: String(d.username || 'Player'),
        reason: String(d.reason || ''),
        durationLabel: String(d.durationLabel || 'Permanent'),
        expiresAtMs: Number(d.expiresAtMs || 0),
        isActive: d.isActive === true,
        bannedByUid: String(d.bannedByUid || ''),
        bannedByUsername: String(d.bannedByUsername || 'Owner'),
        createdAtMs: toMs(d.createdAt),
        updatedAtMs: toMs(d.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'bans');
  }
}

export async function fetchAllAnnouncementsAdmin(): Promise<AnnouncementRecord[]> {
  try {
    const q = query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        title: String(d.title || ''),
        message: String(d.message || ''),
        category: (d.category as AnnouncementRecord['category']) || 'notice',
        isActive: d.isActive === true,
        createdByUid: String(d.createdByUid || ''),
        createdByUsername: String(d.createdByUsername || 'Owner'),
        createdAtMs: toMs(d.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'announcements');
  }
}

export async function fetchAdminGrants(): Promise<AdminGrantRecord[]> {
  try {
    const q = query(collection(db, 'adminGrants'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        targetUserId: String(d.targetUserId || ''),
        targetUsername: String(d.targetUsername || ''),
        adminUid: String(d.adminUid || ''),
        adminUsername: String(d.adminUsername || 'Owner'),
        itemType: (d.itemType as AdminGrantItemType) || 'reward',
        itemId: String(d.itemId || ''),
        itemLabel: String(d.itemLabel || ''),
        amount: Number(d.amount || 0),
        note: String(d.note || ''),
        createdAtMs: toMs(d.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminGrants');
  }
}

export async function fetchAdminLogs(): Promise<AdminLogRecord[]> {
  try {
    const q = query(collection(db, 'adminLogs'), orderBy('createdAt', 'desc'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        action: String(d.action || ''),
        category: (d.category as AdminLogRecord['category']) || 'security',
        adminUid: String(d.adminUid || ''),
        adminUsername: String(d.adminUsername || 'Owner'),
        targetUserId: String(d.targetUserId || ''),
        targetUsername: String(d.targetUsername || ''),
        summary: String(d.summary || ''),
        createdAtMs: toMs(d.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'adminLogs');
  }
}

export async function fetchPremiumOrdersAdmin(): Promise<PremiumOrderRecord[]> {
  try {
    const q = query(collection(db, 'premiumOrders'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        userId: String(d.userId || ''),
        username: String(d.username || ''),
        productId: String(d.productId || ''),
        amountUsd: Number(d.amountUsd || 0),
        provider: String(d.provider || 'Pata Payments'),
        status: (d.status as PremiumOrderRecord['status']) || 'pending',
        eventId: String(d.eventId || ''),
        createdAtMs: toMs(d.createdAt),
      };
    });
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Admin Write Actions (atomic batches with immutable audit logs)
// ---------------------------------------------------------------------------

export async function grantItemToPlayerAdmin(params: {
  targetUsername: string;
  itemType: AdminGrantItemType;
  itemId: string;
  amount: number;
  note: string;
}): Promise<{ targetUsername: string; targetUserId: string; summary: string }> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');

  const safeAmount = Math.max(0, Math.min(1e15, Number(params.amount) || 0));
  const safeNote = params.note.trim().slice(0, 200);
  await validateAdminActionOnServer({
    action: 'give',
    amount: safeAmount,
    reason: safeNote,
  });

  const target = await findPlayerByUsernameAdmin(params.targetUsername);
  if (!target) {
    throw new Error(`Player "${params.targetUsername}" not found.`);
  }

  const playerRef = doc(db, 'players', target.ownerId);
  const leaderboardRef = doc(db, 'leaderboard', target.ownerId);
  const [playerSnap, lbSnap] = await Promise.all([
    getDoc(playerRef),
    getDoc(leaderboardRef).catch(() => null),
  ]);
  if (!playerSnap.exists()) {
    throw new Error('Target player save document does not exist.');
  }

  const d = playerSnap.data();
  let balance = Math.max(0, Number(d.balance || 0));
  let runEarnings = Math.max(0, Number(d.runEarnings || 0));
  let lifetimeEarnings = Math.max(
    runEarnings,
    Number(d.lifetimeEarnings || 0),
    lbSnap && lbSnap.exists() ? Number(lbSnap.data().lifetimeEarnings || 0) : 0
  );
  let maxLifetimeEarnings = Math.max(
    lifetimeEarnings,
    balance,
    Number(d.maxLifetimeEarnings || 0),
    lbSnap && lbSnap.exists() ? Number(lbSnap.data().maxLifetimeEarnings || 0) : 0
  );
  let rebirthCount = Math.max(0, Math.floor(Number(d.rebirthCount || 0)));
  const ownedCoinIds = Array.from(
    new Set(Array.isArray(d.ownedCoinIds) ? d.ownedCoinIds.map(String) : ['bronze_starter'])
  );
  let equippedCoinId = String(d.equippedCoinId || ownedCoinIds[0] || 'bronze_starter');
  const clickLevels = { ...((d.clickUpgradeLevels as Record<string, number>) || {}) };
  const mpsLevels = { ...((d.mpsUpgradeLevels as Record<string, number>) || {}) };
  let hasDoubleMoney = d.hasDoubleMoney === true;
  const premiumPurchases = Array.from(
    new Set(Array.isArray(d.premiumPurchases) ? d.premiumPurchases.map(String) : [])
  );

  let itemLabel = params.itemId;
  let recordedAmount = safeAmount;

  if (params.itemType === 'money' || params.itemType === 'reward') {
    const grantCash = Math.round(Math.max(1, safeAmount) * 100) / 100;
    balance = Math.min(999999999999999999, balance + grantCash);
    runEarnings = Math.min(999999999999999999, runEarnings + grantCash);
    lifetimeEarnings = Math.min(999999999999999999, Math.max(lifetimeEarnings + grantCash, runEarnings));
    maxLifetimeEarnings = Math.max(maxLifetimeEarnings, lifetimeEarnings, balance);
    itemLabel = params.itemType === 'money' ? 'Cash Grant' : 'Special Reward Cash';
    recordedAmount = grantCash;
  } else if (params.itemType === 'coin') {
    const coin = COINS.find((c) => c.id === params.itemId);
    if (!coin) throw new Error('Selected coin does not exist.');
    if (!ownedCoinIds.includes(coin.id) && ownedCoinIds.length < 30) {
      ownedCoinIds.push(coin.id);
    }
    equippedCoinId = coin.id;
    itemLabel = coin.name;
    recordedAmount = 1;
  } else if (params.itemType === 'premium') {
    if (params.itemId === 'x2_money') {
      hasDoubleMoney = true;
      itemLabel = 'x2 Money Pass';
    } else if (params.itemId === 'admin_coin') {
      if (!ownedCoinIds.includes('admin_coin') && ownedCoinIds.length < 30) {
        ownedCoinIds.push('admin_coin');
      }
      equippedCoinId = 'admin_coin';
      itemLabel = 'Admin Coin (x1,000)';
    } else if (params.itemId === 'owner_coin') {
      if (!ownedCoinIds.includes('owner_coin') && ownedCoinIds.length < 30) {
        ownedCoinIds.push('owner_coin');
      }
      equippedCoinId = 'owner_coin';
      itemLabel = 'Owner Coin (x10,000)';
    } else {
      throw new Error('Unknown premium item.');
    }
    if (!premiumPurchases.includes(params.itemId) && premiumPurchases.length < 10) {
      premiumPurchases.push(params.itemId);
    }
    recordedAmount = 1;
  } else if (params.itemType === 'upgrade') {
    const upg = UPGRADES.find((u) => u.id === params.itemId);
    if (!upg) throw new Error('Selected upgrade does not exist.');
    const addLevels = Math.max(1, Math.min(upg.maxLevel, Math.floor(safeAmount || 1)));
    const targetMap = upg.kind === 'click' ? clickLevels : mpsLevels;
    targetMap[upg.id] = Math.min(upg.maxLevel, Math.floor(targetMap[upg.id] || 0) + addLevels);
    itemLabel = `${upg.name} (+${addLevels} Lv)`;
    recordedAmount = addLevels;
  } else if (params.itemType === 'rebirth') {
    const addRebirths = Math.max(1, Math.min(10, Math.floor(safeAmount || 1)));
    rebirthCount = Math.max(rebirthCount, Math.min(10, rebirthCount + addRebirths));
    itemLabel = `Rebirth (+${addRebirths}, max Level 10)`;
    recordedAmount = addRebirths;
  }

  const tempPlayerState: PlayerSaveData = {
    ownerId: target.ownerId,
    username: String(d.username || target.username),
    balance,
    lifetimeEarnings,
    maxLifetimeEarnings,
    runEarnings,
    totalClicks: Number(d.totalClicks || 0),
    clickUpgradeLevels: clickLevels,
    mpsUpgradeLevels: mpsLevels,
    ownedCoinIds,
    equippedCoinId,
    claimedAchievementIds: Array.isArray(d.claimedAchievementIds) ? d.claimedAchievementIds.map(String) : [],
    rebirthCount,
    loginStreak: Number(d.loginStreak || 0),
    lastDailyClaimDate: String(d.lastDailyClaimDate || ''),
    isVerifiedOwner: d.isVerifiedOwner === true,
    hasDoubleMoney,
    premiumPurchases,
    lastSavedAtMs: Number(d.lastSavedAtMs || Date.now()),
    createdAtMs: toMs(d.createdAt, Date.now()),
  };
  const cfg = await fetchGameConfig().catch(() => DEFAULT_GAME_CONFIG);
  const activeEventMult = cfg.eventActive ? cfg.eventMultiplier : 1;
  let activeTempBoostMult: 1 | 2 | 4 = 1;
  try {
    const eventSnap = await getDoc(doc(db, 'newYearEvent', target.ownerId));
    if (eventSnap.exists()) {
      const evData = eventSnap.data();
      const exp = Number(evData.activeBoostExpiresAtMs || 0);
      const mult = evData.activeBoostMultiplier;
      if (Number.isFinite(exp) && exp > Date.now() && (mult === 2 || mult === 4)) {
        activeTempBoostMult = mult;
      }
    }
  } catch {
    activeTempBoostMult = 1;
  }
  const currentMps = getEffectiveMps(tempPlayerState, activeEventMult, activeTempBoostMult);

  const summary = `Granted ${itemLabel} (x${recordedAmount}) to ${target.username}${safeNote ? ` — ${safeNote}` : ''}`.slice(0, 300);

  const batch = writeBatch(db);
  batch.update(playerRef, {
    balance,
    runEarnings,
    lifetimeEarnings,
    maxLifetimeEarnings,
    moneyPerSecond: currentMps,
    clickUpgradeLevels: clickLevels,
    mpsUpgradeLevels: mpsLevels,
    ownedCoinIds,
    equippedCoinId,
    rebirthCount,
    hasDoubleMoney,
    premiumPurchases,
    updatedAt: serverTimestamp(),
  });

  if (lbSnap && lbSnap.exists()) {
    batch.update(leaderboardRef, {
      username: String(d.username || target.username),
      lifetimeEarnings,
      maxLifetimeEarnings,
      moneyPerSecond: currentMps,
      rebirthCount,
      equippedCoinId,
      coinsOwned: ownedCoinIds.length,
      isVerifiedOwner: d.isVerifiedOwner === true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(leaderboardRef, {
      userId: target.ownerId,
      username: String(d.username || target.username),
      lifetimeEarnings,
      maxLifetimeEarnings,
      moneyPerSecond: currentMps,
      rebirthCount,
      equippedCoinId,
      coinsOwned: ownedCoinIds.length,
      isVerifiedOwner: d.isVerifiedOwner === true,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'adminGrants', makeDocId('grant')), {
    targetUserId: target.ownerId,
    targetUsername: String(d.username || target.username),
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    itemType: params.itemType,
    itemId: params.itemId,
    itemLabel,
    amount: recordedAmount,
    note: safeNote,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: `grant_${params.itemType}`,
    category: 'give',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: target.ownerId,
    targetUsername: String(d.username || target.username),
    summary,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${target.ownerId}`);
  }

  return {
    targetUsername: String(d.username || target.username),
    targetUserId: target.ownerId,
    summary,
  };
}

export async function banPlayerAdmin(params: {
  targetUsername: string;
  durationLabel: string;
  durationMs: number; // 0 = permanent
  reason: string;
}): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  const reason = params.reason.trim().slice(0, 300);
  if (!reason) throw new Error('Please provide a ban reason.');

  await validateAdminActionOnServer({ action: 'ban', reason });

  const target = await findPlayerByUsernameAdmin(params.targetUsername);
  if (!target) {
    throw new Error(`Player "${params.targetUsername}" not found.`);
  }
  if (target.username.toLowerCase() === VERIFIED_OWNER_USERNAME || target.ownerId === adminUser.uid) {
    throw new Error('The verified owner account cannot be banned.');
  }

  const expiresAtMs = params.durationMs > 0 ? Date.now() + params.durationMs : 0;
  const banRef = doc(db, 'bans', target.ownerId);
  const existingBan = await getDoc(banRef).catch(() => null);

  const batch = writeBatch(db);
  if (existingBan && existingBan.exists()) {
    batch.update(banRef, {
      username: target.username,
      reason,
      durationLabel: params.durationLabel,
      expiresAtMs,
      isActive: true,
      bannedByUid: adminUser.uid,
      bannedByUsername: VERIFIED_OWNER_USERNAME,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(banRef, {
      userId: target.ownerId,
      username: target.username,
      reason,
      durationLabel: params.durationLabel,
      expiresAtMs,
      isActive: true,
      bannedByUid: adminUser.uid,
      bannedByUsername: VERIFIED_OWNER_USERNAME,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'ban_player',
    category: 'ban',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: target.ownerId,
    targetUsername: target.username,
    summary: `Banned ${target.username} (${params.durationLabel}): ${reason}`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `bans/${target.ownerId}`);
  }
}

export async function unbanPlayerAdmin(ban: BanRecord): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  await validateAdminActionOnServer({ action: 'unban' });

  const batch = writeBatch(db);
  batch.update(doc(db, 'bans', ban.userId), {
    isActive: false,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'unban_player',
    category: 'unban',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: ban.userId,
    targetUsername: ban.username,
    summary: `Unbanned ${ban.username}`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `bans/${ban.userId}`);
  }
}

export async function resetPlayerProgressAdmin(params: {
  targetUserId: string;
  targetUsername: string;
  confirmation: string;
  confirmedStep: boolean;
}): Promise<{
  targetUsername: string;
  targetUserId: string;
  categoriesReset: string[];
  preservedPremiumCount: number;
  summary: string;
}> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');

  const cleanUsername = params.targetUsername.trim();
  const cleanConfirmation = params.confirmation.trim();

  if (!params.confirmedStep || cleanConfirmation !== 'RESET') {
    throw new Error('Confirm the warning checkbox and type RESET to proceed.');
  }

  // Verify owner session and retrieve canonical reset state from backend
  const headers = await getBearerHeaders();
  const serverRes = await fetch(resolveApiUrl('/api/admin/reset-player'), {
    method: 'POST',
    headers,
    body: JSON.stringify({
      targetUserId: params.targetUserId,
      targetUsername: cleanUsername,
      confirmation: cleanConfirmation,
      confirmedStep: params.confirmedStep,
    }),
  });
  const serverData = (await serverRes.json().catch(() => ({}))) as {
    ok?: boolean;
    reason?: string;
    adminUsername?: string;
    categoriesReset?: string[];
    resetState?: {
      balance: number;
      lifetimeEarnings: number;
      runEarnings: number;
      totalClicks: number;
      clickUpgradeLevels: Record<string, number>;
      mpsUpgradeLevels: Record<string, number>;
      equippedCoinId: string;
      claimedAchievementIds: string[];
      rebirthCount: number;
      loginStreak: number;
      lastDailyClaimDate: string;
      lastSavedAtMs: number;
    };
  };
  if (!serverRes.ok || !serverData.ok || !serverData.resetState) {
    throw new Error(serverData.reason || 'Reset rejected by server authorization.');
  }

  const playerRef = doc(db, 'players', params.targetUserId);
  const leaderboardRef = doc(db, 'leaderboard', params.targetUserId);
  const [playerSnap, lbSnap] = await Promise.all([
    getDoc(playerRef),
    getDoc(leaderboardRef).catch(() => null),
  ]);

  if (!playerSnap.exists()) {
    throw new Error('Target player save document does not exist.');
  }

  const d = playerSnap.data();
  const actualUsername = String(d.username || cleanUsername);
  const targetIsVerifiedOwner = d.isVerifiedOwner === true;

  // Preserve verified premium entitlements & coins while resetting all gameplay progression
  const existingOwnedCoins = Array.isArray(d.ownedCoinIds) ? d.ownedCoinIds.map(String) : [];
  const premiumCoinSet = new Set<string>(PREMIUM_COIN_IDS);
  const preservedPremiumCoins = existingOwnedCoins.filter((id) => premiumCoinSet.has(id));
  const nextOwnedCoinIds = Array.from(new Set(['bronze_starter', ...preservedPremiumCoins]));
  const preservedHasDouble = d.hasDoubleMoney === true;
  const preservedPurchases = Array.isArray(d.premiumPurchases)
    ? d.premiumPurchases.map(String)
    : [];
  const preservedPremiumCount =
    (preservedHasDouble ? 1 : 0) + preservedPremiumCoins.length;

  const categoriesReset = serverData.categoriesReset || [
    'Money balance',
    'Lifetime & run earnings',
    'Total clicks',
    'Click & MPS upgrades',
    'Regular coins & equipped coin',
    'Rebirths',
    'Achievements',
    'Daily rewards & streak',
    'Leaderboard stats',
  ];

  const resetState = serverData.resetState;
  const ownerPreserveNote = targetIsVerifiedOwner ? ', verified badge & admin access' : '';
  const summary = `Succeeded: Reset ${actualUsername} (${categoriesReset.join(', ')}). Preserved account${ownerPreserveNote} & ${preservedPremiumCount} purchase(s).`.slice(0, 300);

  const batch = writeBatch(db);
  batch.update(playerRef, {
    balance: resetState.balance,
    lifetimeEarnings: resetState.lifetimeEarnings,
    maxLifetimeEarnings: 0,
    moneyPerSecond: 0,
    runEarnings: resetState.runEarnings,
    totalClicks: resetState.totalClicks,
    clickUpgradeLevels: resetState.clickUpgradeLevels,
    mpsUpgradeLevels: resetState.mpsUpgradeLevels,
    ownedCoinIds: nextOwnedCoinIds,
    equippedCoinId: resetState.equippedCoinId,
    claimedAchievementIds: resetState.claimedAchievementIds,
    rebirthCount: resetState.rebirthCount,
    loginStreak: resetState.loginStreak,
    lastDailyClaimDate: resetState.lastDailyClaimDate,
    hasDoubleMoney: preservedHasDouble,
    premiumPurchases: preservedPurchases,
    lastSavedAtMs: resetState.lastSavedAtMs,
    updatedAt: serverTimestamp(),
  });

  if (lbSnap && lbSnap.exists()) {
    batch.update(leaderboardRef, {
      username: actualUsername,
      lifetimeEarnings: 0,
      maxLifetimeEarnings: 0,
      moneyPerSecond: 0,
      rebirthCount: 0,
      equippedCoinId: resetState.equippedCoinId,
      coinsOwned: nextOwnedCoinIds.length,
      isVerifiedOwner: d.isVerifiedOwner === true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(leaderboardRef, {
      userId: params.targetUserId,
      username: actualUsername,
      lifetimeEarnings: 0,
      maxLifetimeEarnings: 0,
      moneyPerSecond: 0,
      rebirthCount: 0,
      equippedCoinId: resetState.equippedCoinId,
      coinsOwned: nextOwnedCoinIds.length,
      isVerifiedOwner: d.isVerifiedOwner === true,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'reset_player_progress',
    category: 'reset',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: params.targetUserId,
    targetUsername: actualUsername,
    summary,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `players/${params.targetUserId}`);
  }

  return {
    targetUsername: actualUsername,
    targetUserId: params.targetUserId,
    categoriesReset,
    preservedPremiumCount,
    summary,
  };
}

export async function publishAnnouncementAdmin(params: {
  title: string;
  message: string;
  category: AnnouncementRecord['category'];
}): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  const title = params.title.trim().slice(0, 80);
  const message = params.message.trim().slice(0, 400);
  if (!title || !message) throw new Error('Title and message are required.');

  await validateAdminActionOnServer({ action: 'announcement', reason: message.slice(0, 300) });

  const annId = makeDocId('ann');
  const batch = writeBatch(db);
  batch.set(doc(db, 'announcements', annId), {
    title,
    message,
    category: params.category,
    isActive: true,
    createdByUid: adminUser.uid,
    createdByUsername: VERIFIED_OWNER_USERNAME,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'publish_announcement',
    category: 'announcement',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: '',
    targetUsername: 'ALL',
    summary: `Published ${params.category}: ${title}`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `announcements/${annId}`);
  }
}

export async function toggleOrDeleteAnnouncementAdmin(
  ann: AnnouncementRecord,
  mode: 'toggle' | 'delete'
): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  await validateAdminActionOnServer({ action: 'announcement' });

  if (mode === 'delete') {
    await deleteDoc(doc(db, 'announcements', ann.id));
  } else {
    await setDoc(
      doc(db, 'announcements', ann.id),
      {
        title: ann.title,
        message: ann.message,
        category: ann.category,
        isActive: !ann.isActive,
        createdByUid: adminUser.uid,
        createdByUsername: VERIFIED_OWNER_USERNAME,
      },
      { merge: true }
    );
  }

  await setDoc(doc(db, 'adminLogs', makeDocId('log')), {
    action: mode === 'delete' ? 'delete_announcement' : 'toggle_announcement',
    category: 'announcement',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: '',
    targetUsername: 'ALL',
    summary:
      mode === 'delete'
        ? `Deleted announcement: ${ann.title}`.slice(0, 300)
        : `${!ann.isActive ? 'Activated' : 'Hidden'} announcement: ${ann.title}`.slice(0, 300),
    createdAt: serverTimestamp(),
  });
}

export async function saveGameConfigAdmin(next: GameConfig): Promise<void> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  await validateAdminActionOnServer({ action: 'config' });

  const cleanEventMult = Math.max(1, Math.min(10, Number(next.eventMultiplier) || 1));
  const cleanDailyMult = Math.max(0.5, Math.min(10, Number(next.dailyRewardMultiplier) || 1));
  const cleanEventName = next.eventName.trim().slice(0, 60);

  const batch = writeBatch(db);
  batch.set(doc(db, 'gameConfig', 'global'), {
    maintenanceMode: Boolean(next.maintenanceMode),
    shopEnabled: Boolean(next.shopEnabled),
    leaderboardEnabled: Boolean(next.leaderboardEnabled),
    dailyRewardsEnabled: Boolean(next.dailyRewardsEnabled),
    eventActive: Boolean(next.eventActive),
    eventName: cleanEventName,
    eventMultiplier: cleanEventMult,
    dailyRewardMultiplier: cleanDailyMult,
    updatedByUid: adminUser.uid,
    updatedByUsername: VERIFIED_OWNER_USERNAME,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'update_game_config',
    category: 'config',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: 'global',
    targetUsername: 'SYSTEM',
    summary: `Config updated (maint=${next.maintenanceMode}, shop=${next.shopEnabled}, event=${next.eventActive ? `${cleanEventMult}x` : 'off'}, daily=${cleanDailyMult}x)`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'gameConfig/global');
  }
}

export async function purgeNonRegisteredLeaderboardEntriesAdmin(): Promise<{
  removedCount: number;
  removedUsernames: string[];
}> {
  const adminUser = auth.currentUser;
  if (!adminUser) throw new Error('Must be signed in as owner.');
  await validateAdminActionOnServer({ action: 'config' });

  const lbSnap = await getDocs(query(collection(db, 'leaderboard'), limit(500)));
  const targets = lbSnap.docs.filter((docSnap) => {
    const d = docSnap.data();
    const userId = String(d.userId || docSnap.id);
    const username = String(d.username || '');
    const isVerifiedOwner = d.isVerifiedOwner === true;
    // Never delete the verified owner or any genuine registered player
    if (isVerifiedOwner && username === VERIFIED_OWNER_USERNAME) return false;
    return !isGenuineRegisteredLeaderboardEntry({
      userId,
      username,
      isVerifiedOwner,
    });
  });

  if (targets.length === 0) {
    return { removedCount: 0, removedUsernames: [] };
  }

  const removedUsernames: string[] = [];
  const batch = writeBatch(db);
  for (const docSnap of targets.slice(0, 400)) {
    const uname = String(docSnap.data().username || docSnap.id);
    removedUsernames.push(uname);
    batch.delete(doc(db, 'leaderboard', docSnap.id));
  }

  batch.set(doc(db, 'adminLogs', makeDocId('log')), {
    action: 'purge_non_registered_leaderboard',
    category: 'security',
    adminUid: adminUser.uid,
    adminUsername: VERIFIED_OWNER_USERNAME,
    targetUserId: 'leaderboard',
    targetUsername: `${targets.length} entries`,
    summary: `Removed ${targets.length} guest/test leaderboard entry(s): ${removedUsernames.slice(0, 8).join(', ')}`.slice(0, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'leaderboard');
  }

  return {
    removedCount: removedUsernames.length,
    removedUsernames,
  };
}

