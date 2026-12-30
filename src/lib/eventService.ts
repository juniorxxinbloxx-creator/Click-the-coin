import { collection, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import {
  createInitialEventProgress,
  DEFAULT_NEW_YEAR_EVENT_CONFIG,
  getActiveWheelRewards,
  getPart2CountdownMs,
  isNewYearEventLive,
  isNewYearPart2Released,
  NEW_YEAR_EVENT_ID,
  NEW_YEAR_PART2_WHEEL_REWARDS,
  normalizeTempBoostMultiplier,
  PART2_RELEASE_ISO,
  PART2_RELEASE_MS,
  PART2_TIMEZONE,
} from '../game/newYearEvent';
import { getMaxRebirthLevelForTime } from '../game/economy';
import type {
  CurrencyExpirationPolicy,
  EventAdminStatsResponse,
  EventTransactionRecord,
  NewYearEventConfig,
  PlayerEventProgress,
  WheelRewardDefinition,
} from '../game/types';
import { auth, db } from './firebase';
import { resolveApiUrl } from './apiConfig';

export interface EventStatusResponse {
  config: NewYearEventConfig;
  isLive: boolean;
  eventEnded: boolean;
  serverTimeMs: number;
  part2Released: boolean;
  part2ReleaseIso: string;
  part2ReleaseMs: number;
  part2Timezone: string;
  part2CountdownMs: number;
  maxRebirthLevel: number;
  wheelCost: number;
  wheelRewards: WheelRewardDefinition[];
  part2WheelRewards: WheelRewardDefinition[];
  clickCycleTarget: number;
  fireworksPerCycle: number;
}

export interface RecordClicksResponse {
  ok: boolean;
  accepted: boolean;
  alreadyProcessed?: boolean;
  eventEnded?: boolean;
  reason?: string;
  acceptedClicks?: number;
  awardedCycles?: number;
  awardedFireworks?: number;
  eventProgress?: PlayerEventProgress;
  serverTimeMs?: number;
}

export interface WheelSpinResponse {
  ok: boolean;
  eventEnded?: boolean;
  reason?: string;
  spinId?: string;
  part2Released?: boolean;
  rewardIndex?: number;
  reward?: WheelRewardDefinition;
  alreadyOwned?: boolean;
  balance?: number;
  runEarnings?: number;
  lifetimeEarnings?: number;
  maxLifetimeEarnings?: number;
  ownedCoinIds?: string[];
  eventProgress?: PlayerEventProgress;
  serverTimeMs?: number;
}

export interface BuyEventCoinResponse {
  ok: boolean;
  eventEnded?: boolean;
  reason?: string;
  coinId?: string;
  fireworksBalance?: number;
  ownedCoinIds?: string[];
  eventProgress?: PlayerEventProgress;
  serverTimeMs?: number;
}

export function generateEventTxId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.slice(0, 80);
}

async function getAuthHeaders(): Promise<Record<string, string> | null> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) return null;
  const token = await user.getIdToken().catch(() => null);
  if (!token) return null;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

export async function fetchEventStatus(): Promise<EventStatusResponse> {
  try {
    const res = await fetch(resolveApiUrl('/api/event/status'), { method: 'GET' });
    if (res.ok) {
      const data = (await res.json()) as EventStatusResponse;
      return data;
    }
  } catch {
    // Fall back to direct public Firestore config read below
  }

  const fallbackConfig = await fetchEventConfigDirect();
  const now = Date.now();
  const isLive = isNewYearEventLive(fallbackConfig, now);
  const part2Released = isNewYearPart2Released(now);
  return {
    config: fallbackConfig,
    isLive,
    eventEnded: !isLive,
    serverTimeMs: now,
    part2Released,
    part2ReleaseIso: PART2_RELEASE_ISO,
    part2ReleaseMs: PART2_RELEASE_MS,
    part2Timezone: PART2_TIMEZONE,
    part2CountdownMs: getPart2CountdownMs(now),
    maxRebirthLevel: getMaxRebirthLevelForTime(part2Released),
    wheelCost: 1_000_000_000,
    wheelRewards: getActiveWheelRewards(now),
    part2WheelRewards: NEW_YEAR_PART2_WHEEL_REWARDS,
    clickCycleTarget: 250,
    fireworksPerCycle: 500,
  };
}

export async function fetchEventConfigDirect(): Promise<NewYearEventConfig> {
  try {
    const snap = await getDoc(doc(db, 'eventConfig', NEW_YEAR_EVENT_ID));
    if (!snap.exists()) return { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
    const d = snap.data();
    const deadlineIso =
      typeof d.deadlineIso === 'string' && Number.isFinite(Date.parse(d.deadlineIso))
        ? d.deadlineIso
        : DEFAULT_NEW_YEAR_EVENT_CONFIG.deadlineIso;
    const rawPolicy = d.currencyExpirationPolicy;
    const currencyExpirationPolicy: CurrencyExpirationPolicy =
      rawPolicy === 'freeze' || rawPolicy === 'convert_disabled' ? rawPolicy : 'preserve';
    return {
      eventId: NEW_YEAR_EVENT_ID,
      title:
        typeof d.title === 'string' && d.title.trim().length > 0
          ? d.title.trim()
          : DEFAULT_NEW_YEAR_EVENT_CONFIG.title,
      enabled: d.enabled !== false,
      deadlineIso,
      deadlineMs: Date.parse(deadlineIso),
      timezone:
        typeof d.timezone === 'string' && d.timezone.trim().length > 0
          ? d.timezone.trim()
          : DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone,
      currencyExpirationPolicy,
      updatedByUid: String(d.updatedByUid || ''),
      updatedByUsername: String(d.updatedByUsername || ''),
      updatedAtMs:
        d.updatedAt && typeof d.updatedAt === 'object' && 'toMillis' in d.updatedAt
          ? d.updatedAt.toMillis()
          : 0,
    };
  } catch {
    return { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
  }
}

export async function loadMyEventProgress(
  uid: string,
  username: string
): Promise<PlayerEventProgress> {
  try {
    const snap = await getDoc(doc(db, 'newYearEvent', uid));
    if (!snap.exists()) {
      return createInitialEventProgress(uid, username);
    }
    const d = snap.data();
    const boostMult = normalizeTempBoostMultiplier(d.activeBoostMultiplier);
    const rawCounts = d.wheelRewardCounts;
    const wheelRewardCounts: Record<string, number> = {};
    if (rawCounts && typeof rawCounts === 'object' && !Array.isArray(rawCounts)) {
      for (const [k, v] of Object.entries(rawCounts as Record<string, unknown>)) {
        const n = Math.max(0, Math.floor(Number(v) || 0));
        if (n > 0) wheelRewardCounts[k] = n;
      }
    }
    return {
      userId: uid,
      username: typeof d.username === 'string' && d.username.length >= 3 ? d.username : username,
      fireworksBalance: Math.max(0, Math.floor(Number(d.fireworksBalance || 0))),
      totalFireworksEarned: Math.max(0, Math.floor(Number(d.totalFireworksEarned || 0))),
      totalFireworksSpent: Math.max(0, Math.floor(Number(d.totalFireworksSpent || 0))),
      validatedEventClicks: Math.max(0, Math.floor(Number(d.validatedEventClicks || 0))),
      rewardedClickCycles: Math.max(0, Math.floor(Number(d.rewardedClickCycles || 0))),
      ownedEventCoinIds: Array.isArray(d.ownedEventCoinIds)
        ? Array.from(new Set(d.ownedEventCoinIds.map(String)))
        : [],
      wheelSpinsCount: Math.max(0, Math.floor(Number(d.wheelSpinsCount || 0))),
      wheelRewardCounts,
      activeBoostMultiplier: boostMult,
      activeBoostStartedAtMs: Math.max(0, Math.floor(Number(d.activeBoostStartedAtMs || 0))),
      activeBoostExpiresAtMs: Math.max(0, Math.floor(Number(d.activeBoostExpiresAtMs || 0))),
      lastClickRecordedAtMs: Math.max(0, Math.floor(Number(d.lastClickRecordedAtMs || 0))),
      lastSpinAtMs: Math.max(0, Math.floor(Number(d.lastSpinAtMs || 0))),
      updatedAtMs:
        d.updatedAt && typeof d.updatedAt === 'object' && 'toMillis' in d.updatedAt
          ? d.updatedAt.toMillis()
          : Date.now(),
    };
  } catch {
    return createInitialEventProgress(uid, username);
  }
}

export async function loadMyRecentWheelHistory(uid: string): Promise<EventTransactionRecord[]> {
  try {
    const q = query(
      collection(db, 'eventTransactions'),
      where('userId', '==', uid),
      orderBy('serverTimeMs', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          userId: String(d.userId || uid),
          username: String(d.username || ''),
          txType: String(d.txType || 'wheel_spin') as EventTransactionRecord['txType'],
          rewardId: String(d.rewardId || ''),
          label: String(d.label || ''),
          fireworksDelta: Number(d.fireworksDelta || 0),
          moneyDelta: Number(d.moneyDelta || 0),
          coinId: String(d.coinId || ''),
          alreadyOwned: d.alreadyOwned === true,
          serverTimeMs: Number(d.serverTimeMs || 0),
        };
      })
      .filter((t) => t.txType === 'wheel_spin')
      .slice(0, 10);
  } catch {
    // Graceful fallback without composite index requirement
    try {
      const q = query(
        collection(db, 'eventTransactions'),
        where('userId', '==', uid),
        limit(40)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            userId: String(d.userId || uid),
            username: String(d.username || ''),
            txType: String(d.txType || 'wheel_spin') as EventTransactionRecord['txType'],
            rewardId: String(d.rewardId || ''),
            label: String(d.label || ''),
            fireworksDelta: Number(d.fireworksDelta || 0),
            moneyDelta: Number(d.moneyDelta || 0),
            coinId: String(d.coinId || ''),
            alreadyOwned: d.alreadyOwned === true,
            serverTimeMs: Number(d.serverTimeMs || 0),
          };
        })
        .filter((t) => t.txType === 'wheel_spin')
        .sort((a, b) => b.serverTimeMs - a.serverTimeMs)
        .slice(0, 10);
    } catch {
      return [];
    }
  }
}

export async function recordEventClicks(
  clicksDelta: number,
  batchId = generateEventTxId('clk'),
  options?: { keepalive?: boolean; cachedToken?: string | null }
): Promise<RecordClicksResponse> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    return { ok: false, accepted: false, reason: 'Please sign in to earn Fireworks.' };
  }
  let token = options?.keepalive ? options.cachedToken ?? null : null;
  if (!token) {
    token = await user.getIdToken().catch(() => options?.cachedToken ?? null);
  }
  if (!token) {
    return { ok: false, accepted: false, reason: 'Please sign in to earn Fireworks.' };
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  try {
    const res = await fetch(resolveApiUrl('/api/event/clicks/record'), {
      method: 'POST',
      keepalive: options?.keepalive === true,
      headers,
      body: JSON.stringify({ clicksDelta: Math.min(120, Math.max(1, Math.floor(clicksDelta))), batchId }),
    });
    const data = (await res.json().catch(() => ({}))) as RecordClicksResponse;
    return { ...data, ok: res.ok && data.ok !== false };
  } catch {
    return { ok: false, accepted: false, reason: 'Network error recording event clicks.' };
  }
}

export async function spinNewYearWheel(
  spinId = generateEventTxId('spin')
): Promise<WheelSpinResponse> {
  const headers = await getAuthHeaders();
  if (!headers) {
    return { ok: false, reason: 'Please sign in to spin the New Year’s Wheel.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/event/wheel/spin'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ spinId }),
    });
    const data = (await res.json().catch(() => ({}))) as WheelSpinResponse;
    return { ...data, ok: res.ok && data.ok === true };
  } catch {
    return { ok: false, reason: 'Connection error while spinning. No money was deducted.' };
  }
}

export async function buyEventShopCoin(
  coinId: string,
  purchaseId = generateEventTxId('evbuy')
): Promise<BuyEventCoinResponse> {
  const headers = await getAuthHeaders();
  if (!headers) {
    return { ok: false, reason: 'Please sign in to purchase event coins.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/event/shop/buy'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ coinId, purchaseId }),
    });
    const data = (await res.json().catch(() => ({}))) as BuyEventCoinResponse;
    return { ...data, ok: res.ok && data.ok === true };
  } catch {
    return { ok: false, reason: 'Connection error. No Fireworks were spent.' };
  }
}

export async function updateNewYearEventConfig(payload: {
  enabled: boolean;
  title: string;
  deadlineIso: string;
  timezone: string;
  currencyExpirationPolicy: CurrencyExpirationPolicy;
}): Promise<{ ok: boolean; config?: NewYearEventConfig; isLive?: boolean; reason?: string }> {
  const headers = await getAuthHeaders();
  if (!headers) {
    return { ok: false, reason: 'Owner authentication required.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/event/config'), {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      config?: NewYearEventConfig;
      isLive?: boolean;
      reason?: string;
    };
    return { ...data, ok: res.ok && data.ok === true };
  } catch {
    return { ok: false, reason: 'Failed to update event configuration.' };
  }
}

export async function fetchEventAdminStats(): Promise<{
  ok: boolean;
  stats?: EventAdminStatsResponse;
  reason?: string;
}> {
  const headers = await getAuthHeaders();
  if (!headers) {
    return { ok: false, reason: 'Owner authentication required.' };
  }
  try {
    const res = await fetch(resolveApiUrl('/api/event/admin/stats'), { method: 'GET', headers });
    const data = (await res.json().catch(() => ({}))) as Partial<EventAdminStatsResponse> & {
      ok?: boolean;
      reason?: string;
    };
    if (!res.ok || data.ok !== true) {
      return { ok: false, reason: data.reason || 'Could not load event analytics.' };
    }
    return {
      ok: true,
      stats: {
        totalFireworksEarned: Number(data.totalFireworksEarned || 0),
        totalFireworksSpent: Number(data.totalFireworksSpent || 0),
        totalWheelSpins: Number(data.totalWheelSpins || 0),
        totalShopPurchases: Number(data.totalShopPurchases || 0),
        participatingPlayers: Number(data.participatingPlayers || 0),
        rewardCounts: (data.rewardCounts as Record<string, number>) || {},
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
        suspiciousRecords: Array.isArray(data.suspiciousRecords) ? data.suspiciousRecords : [],
        serverTimeMs: Number(data.serverTimeMs || Date.now()),
      },
    };
  } catch {
    return { ok: false, reason: 'Network error loading event analytics.' };
  }
}
