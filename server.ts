import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request } from 'express';
import {
  COINS,
  computeMaxPlausibleEarningsDelta,
  EVENT_COIN_IDS,
  EVENT_SHOP_COINS,
  getCoinById,
  getEffectiveMps,
  getMaxRebirthLevelForTime,
  getNextRebirthThreshold,
  getNextRebirthTier,
  getRebirthMultiplier,
  isMaxRebirthLevel,
  MAX_REBIRTH_LEVEL,
  PREMIUM_COIN_IDS,
} from './src/game/economy.ts';
import {
  CLICKS_PER_FIREWORKS_REWARD,
  computeNextTempBoostState,
  createInitialEventProgress,
  DEFAULT_NEW_YEAR_EVENT_CONFIG,
  FIREWORKS_PER_CLICK_CYCLE,
  getActiveTempBoostMultiplier,
  getActiveWheelRewards,
  getPart2CountdownMs,
  isNewYearEventLive,
  isNewYearPart2Released,
  NEW_YEAR_EVENT_ID,
  NEW_YEAR_PART2_WHEEL_REWARDS,
  NEW_YEAR_WHEEL_COST,
  NEW_YEAR_WHEEL_REWARDS,
  normalizeTempBoostMultiplier,
  PART2_RELEASE_ISO,
  PART2_RELEASE_MS,
  PART2_TIMEZONE,
  selectWheelRewardFromRoll,
  WHEEL_TOTAL_WEIGHT,
} from './src/game/newYearEvent.ts';
import type {
  CurrencyExpirationPolicy,
  EventTransactionRecord,
  NewYearEventConfig,
  PlayerEventProgress,
} from './src/game/types.ts';
import {
  createPataGateway,
  readPataConfigFromEnv,
} from './server/payments/pata.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_COIN_IDS = new Set(COINS.map((c) => c.id));
const pataGateway = createPataGateway();
const SIGNING_SECRET =
  process.env.SCORE_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');

const AUTHORIZED_OWNER_EMAIL = 'juniorxxinbloxx@gmail.com';
const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

// Load public Firebase project & database IDs from config for strict JWT audience/issuer and owner UID checks
let FIREBASE_PROJECT_ID = '';
let FIRESTORE_DATABASE_ID = '(default)';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    FIREBASE_PROJECT_ID = String(parsed.projectId || '');
    if (parsed.firestoreDatabaseId) {
      FIRESTORE_DATABASE_ID = String(parsed.firestoreDatabaseId);
    }
  }
} catch {
  FIREBASE_PROJECT_ID = '';
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error('Could not retrieve Firebase signing certificates.');
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const match = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = match ? Math.min(3600, Math.max(60, Number(match[1]))) : 300;
  certCache = { certs, expiresAtMs: now + ttlSec * 1000 };
  return certs;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  signInProvider?: string | null;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export function computeEmailSha256(email: string): string {
  return crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || !FIREBASE_PROJECT_ID) return null;

  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const signedData = `${parts[0]}.${parts[1]}`;
    const signature = decodeBase64Url(parts[2]);
    const isValidSig = crypto.verify(
      'RSA-SHA256',
      Buffer.from(signedData),
      certPem,
      signature
    );
    if (!isValidSig) return null;

    const payload = JSON.parse(decodeBase64Url(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      firebase?: {
        sign_in_provider?: string;
      };
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length < 1 || payload.sub.length > 128) {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

    if (
      payload.firebase?.sign_in_provider === 'anonymous' ||
      typeof payload.email !== 'string' ||
      payload.email.trim().length < 3
    ) {
      return null;
    }

    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      signInProvider:
        typeof payload.firebase?.sign_in_provider === 'string'
          ? payload.firebase.sign_in_provider
          : null,
    };
  } catch {
    return null;
  }
}

interface OwnerUidResolution {
  ok: boolean;
  exists: boolean;
  ownerUid: string | null;
}

interface OwnerUidCache {
  resolution: OwnerUidResolution;
  expiresAtMs: number;
}

let ownerUidCache: OwnerUidCache | null = null;

async function resolveAuthorizedOwnerUid(): Promise<OwnerUidResolution> {
  const envOwnerUid = process.env.AUTHORIZED_OWNER_UID?.trim();
  if (envOwnerUid) {
    return { ok: true, exists: true, ownerUid: envOwnerUid };
  }

  const now = Date.now();
  if (ownerUidCache && ownerUidCache.expiresAtMs > now) {
    return ownerUidCache.resolution;
  }

  if (!FIREBASE_PROJECT_ID || !FIRESTORE_DATABASE_ID) {
    return { ok: false, exists: false, ownerUid: null };
  }

  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FIREBASE_PROJECT_ID
    )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents/usernames/junior_owner`;
    const resp = await fetch(url, { method: 'GET' });
    if (resp.status === 404) {
      const res: OwnerUidResolution = { ok: true, exists: false, ownerUid: null };
      ownerUidCache = { resolution: res, expiresAtMs: now + 5_000 };
      return res;
    }
    if (!resp.ok) {
      return { ok: false, exists: false, ownerUid: null };
    }
    const data = (await resp.json()) as {
      fields?: { ownerId?: { stringValue?: string } };
    };
    const ownerUid = data.fields?.ownerId?.stringValue?.trim() || null;
    if (!ownerUid) {
      return { ok: false, exists: false, ownerUid: null };
    }
    const res: OwnerUidResolution = { ok: true, exists: true, ownerUid };
    ownerUidCache = { resolution: res, expiresAtMs: now + 60_000 };
    return res;
  } catch {
    return { ok: false, exists: false, ownerUid: null };
  }
}

export async function isAuthorizedOwner(user: VerifiedFirebaseUser | null): Promise<boolean> {
  if (!user || !user.emailVerified || user.email !== AUTHORIZED_OWNER_EMAIL) {
    return false;
  }
  const ownerResolution = await resolveAuthorizedOwnerUid();
  if (!ownerResolution.ok) {
    return false;
  }
  if (ownerResolution.exists) {
    return Boolean(ownerResolution.ownerUid && user.uid === ownerResolution.ownerUid);
  }
  // Only reachable on a brand-new empty database before the owner claims usernames/junior_owner
  return true;
}

interface SnapshotInput {
  balance: number;
  lifetimeEarnings: number;
  runEarnings: number;
  totalClicks: number;
  clickUpgradeLevels: Record<string, number>;
  mpsUpgradeLevels: Record<string, number>;
  ownedCoinIds: string[];
  equippedCoinId: string;
  rebirthCount: number;
  hasDoubleMoney?: boolean;
  lastSavedAtMs: number;
}

function isValidNumber(value: unknown, min = 0, max = 1e30): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isValidLevelMap(value: unknown): value is Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 20) return false;
  return entries.every(
    ([key, val]) =>
      key.length > 0 &&
      key.length <= 40 &&
      typeof val === 'number' &&
      Number.isInteger(val) &&
      val >= 0 &&
      val <= 1000
  );
}

function isValidSnapshot(value: unknown): value is SnapshotInput {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  if (
    !isValidNumber(s.balance) ||
    !isValidNumber(s.lifetimeEarnings) ||
    !isValidNumber(s.runEarnings) ||
    !isValidNumber(s.totalClicks, 0, 1e12) ||
    !isValidNumber(s.rebirthCount, 0, 10000) ||
    !isValidNumber(s.lastSavedAtMs, 1600000000000, 4102444800000)
  ) {
    return false;
  }
  if (!Number.isInteger(s.totalClicks) || !Number.isInteger(s.rebirthCount)) return false;
  if (s.isVerifiedOwner !== undefined && typeof s.isVerifiedOwner !== 'boolean') return false;
  if (s.hasDoubleMoney !== undefined && typeof s.hasDoubleMoney !== 'boolean') return false;
  if (!isValidLevelMap(s.clickUpgradeLevels) || !isValidLevelMap(s.mpsUpgradeLevels)) return false;
  if (!Array.isArray(s.ownedCoinIds) || s.ownedCoinIds.length < 1 || s.ownedCoinIds.length > 30) {
    return false;
  }
  if (
    !s.ownedCoinIds.every(
      (id) => typeof id === 'string' && VALID_COIN_IDS.has(id)
    )
  ) {
    return false;
  }
  if (
    typeof s.equippedCoinId !== 'string' ||
    !s.ownedCoinIds.includes(s.equippedCoinId)
  ) {
    return false;
  }
  return true;
}

function signReceipt(payload: Record<string, unknown>): string {
  return crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(JSON.stringify(payload))
    .digest('hex');
}

// ============================================================================
// Firestore REST helpers (forwards verified caller's own Firebase ID token)
// ============================================================================

type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
  createTime?: string;
  updateTime?: string;
}

function getFirestoreBaseUrl(): string {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;
}

function getFirestoreDocName(docPath: string): string {
  return `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${docPath}`;
}

function toFsValue(value: unknown): FsValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { doubleValue: 0 };
    if (Number.isInteger(value) && Math.abs(value) <= 9007199254740991) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === 'string') return { stringValue: value };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toFsValue(item)) } };
  }
  if (typeof value === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

function toFsFields(obj: Record<string, unknown>): Record<string, FsValue> {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return fields;
}

function fromFsValue(val: FsValue | undefined): unknown {
  if (!val) return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) {
    const ms = Date.parse(val.timestampValue);
    return Number.isFinite(ms) ? ms : 0;
  }
  if ('arrayValue' in val) {
    return (val.arrayValue.values || []).map((item) => fromFsValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(doc: FsDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFsValue(v);
  }
  return out;
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 10 ? token : null;
}

async function fsGetDoc(
  docPath: string,
  bearerToken?: string | null,
  timeoutMs = 10_000
): Promise<{ exists: boolean; data: Record<string, unknown> | null; updateTime?: string; errorStatus?: number; errorText?: string }> {
  if (!FIREBASE_PROJECT_ID || !FIRESTORE_DATABASE_ID) {
    return { exists: false, data: null, errorStatus: 500, errorText: 'Firestore not configured' };
  }
  const headers: Record<string, string> = {};
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${getFirestoreBaseUrl()}/${docPath}`, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (resp.status === 404) {
      return { exists: false, data: null };
    }
    if (!resp.ok) {
      const errorText = await resp.text().catch(() => '');
      return { exists: false, data: null, errorStatus: resp.status, errorText };
    }
    const doc = (await resp.json()) as FsDocument;
    return {
      exists: true,
      data: fromFsDoc(doc),
      updateTime: doc.updateTime,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      exists: false,
      data: null,
      errorStatus: isAbort ? 504 : 503,
      errorText: isAbort ? 'Firestore request timed out' : 'Firestore network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

interface FsCommitWrite {
  update?: { name: string; fields: Record<string, FsValue> };
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: Array<{ fieldPath: string; setToServerValue: 'REQUEST_TIME' }>;
  currentDocument?: { exists?: boolean; updateTime?: string };
}

async function fsCommitWrites(
  writes: FsCommitWrite[],
  bearerToken: string,
  timeoutMs = 10_000
): Promise<{ ok: boolean; status: number; errorText?: string }> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents:commit`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ writes }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errorText = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, errorText };
    }
    return { ok: true, status: 200 };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: isAbort ? 504 : 503,
      errorText: isAbort ? 'Firestore commit timed out' : 'Firestore network error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fsListCollection(
  collectionId: string,
  bearerToken: string,
  pageSize = 300
): Promise<{ ok: boolean; docs: Array<{ id: string; data: Record<string, unknown> }>; errorText?: string }> {
  const safeSize = Math.max(1, Math.min(500, Math.floor(pageSize)));
  const url = `${getFirestoreBaseUrl()}/${encodeURIComponent(collectionId)}?pageSize=${safeSize}`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${bearerToken}` },
  });
  if (!resp.ok) {
    const errorText = await resp.text().catch(() => '');
    return { ok: false, docs: [], errorText };
  }
  const payload = (await resp.json()) as { documents?: FsDocument[] };
  const docs = (payload.documents || []).map((d) => {
    const nameParts = (d.name || '').split('/');
    return {
      id: nameParts[nameParts.length - 1] || '',
      data: fromFsDoc(d),
    };
  });
  return { ok: true, docs };
}

// ============================================================================
// New Year's Fireworks Festival config cache & anti-abuse tracking
// ============================================================================

let eventConfigCache: { config: NewYearEventConfig; expiresAtMs: number } | null = null;
let globalGameConfigCache: {
  eventActive: boolean;
  eventMultiplier: number;
  expiresAtMs: number;
} | null = null;
const SAFE_TX_ID_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;
const EVENT_SHOP_COIN_MAP = new Map(EVENT_SHOP_COINS.map((c) => [c.id, c]));
const PREMIUM_COIN_ID_SET = new Set<string>(PREMIUM_COIN_IDS);

const clickRateTracker = new Map<string, { windowStartMs: number; countInWindow: number }>();
const spinCooldownMap = new Map<string, number>();
const rebirthInFlightUids = new Set<string>();
const saveInFlightUids = new Set<string>();
const recentSaveTxCache = new Map<string, { expiresAtMs: number; payload: Record<string, unknown> }>();

async function fetchCachedGlobalEventMultiplier(): Promise<{
  eventActive: boolean;
  eventMultiplier: number;
}> {
  const now = Date.now();
  if (globalGameConfigCache && globalGameConfigCache.expiresAtMs > now) {
    return {
      eventActive: globalGameConfigCache.eventActive,
      eventMultiplier: globalGameConfigCache.eventMultiplier,
    };
  }
  const cfgRes = await fsGetDoc('gameConfig/global').catch(() => null);
  const cfgData = cfgRes && cfgRes.exists ? cfgRes.data : null;
  const eventActive = cfgData?.eventActive === true;
  const eventMultiplier =
    eventActive &&
    typeof cfgData?.eventMultiplier === 'number' &&
    Number.isFinite(cfgData.eventMultiplier) &&
    cfgData.eventMultiplier >= 1 &&
    cfgData.eventMultiplier <= 10
      ? cfgData.eventMultiplier
      : 1;
  globalGameConfigCache = {
    eventActive,
    eventMultiplier,
    expiresAtMs: now + 5_000,
  };
  return { eventActive, eventMultiplier };
}

function mapsEqual(a: Record<string, number>, b: Record<string, number>): boolean {
  const aKeys = Object.keys(a).filter((k) => (a[k] || 0) > 0);
  const bKeys = Object.keys(b).filter((k) => (b[k] || 0) > 0);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => a[k] === b[k]);
}

function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sanitizeLevelMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 20)) {
    if (k.length > 0 && k.length <= 40) {
      const safe = Math.max(0, Math.min(1000, Math.floor(Number(v) || 0)));
      if (safe > 0) out[k] = safe;
    }
  }
  return out;
}

function roundMoney4(n: number): number {
  return Math.max(0, Math.round((Number.isFinite(n) ? n : 0) * 10000) / 10000);
}

function parseEventConfigDoc(raw: Record<string, unknown> | null): NewYearEventConfig {
  if (!raw) return { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
  const deadlineIso =
    typeof raw.deadlineIso === 'string' && Number.isFinite(Date.parse(raw.deadlineIso))
      ? raw.deadlineIso
      : DEFAULT_NEW_YEAR_EVENT_CONFIG.deadlineIso;
  const rawPolicy = raw.currencyExpirationPolicy;
  const currencyExpirationPolicy: CurrencyExpirationPolicy =
    rawPolicy === 'freeze' || rawPolicy === 'convert_disabled' ? rawPolicy : 'preserve';
  return {
    eventId: NEW_YEAR_EVENT_ID,
    title:
      typeof raw.title === 'string' && raw.title.trim().length > 0
        ? raw.title.trim().slice(0, 80)
        : DEFAULT_NEW_YEAR_EVENT_CONFIG.title,
    enabled: raw.enabled !== false,
    deadlineIso,
    deadlineMs: Date.parse(deadlineIso),
    timezone:
      typeof raw.timezone === 'string' && raw.timezone.trim().length > 0
        ? raw.timezone.trim().slice(0, 60)
        : DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone,
    currencyExpirationPolicy,
    updatedByUid: typeof raw.updatedByUid === 'string' ? raw.updatedByUid : '',
    updatedByUsername: typeof raw.updatedByUsername === 'string' ? raw.updatedByUsername : '',
    updatedAtMs: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

async function fetchActiveEventConfig(forceRefresh = false): Promise<NewYearEventConfig> {
  const now = Date.now();
  if (!forceRefresh && eventConfigCache && eventConfigCache.expiresAtMs > now) {
    return eventConfigCache.config;
  }
  const res = await fsGetDoc(`eventConfig/${NEW_YEAR_EVENT_ID}`).catch(() => null);
  const config = res && res.exists ? parseEventConfigDoc(res.data) : { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
  eventConfigCache = { config, expiresAtMs: now + 10_000 };
  return config;
}

export function getPart2ServerState(serverTimeMs: number) {
  const part2Released = isNewYearPart2Released(serverTimeMs);
  return {
    part2Released,
    part2ReleaseIso: PART2_RELEASE_ISO,
    part2ReleaseMs: PART2_RELEASE_MS,
    part2Timezone: PART2_TIMEZONE,
    part2CountdownMs: getPart2CountdownMs(serverTimeMs),
    maxRebirthLevel: getMaxRebirthLevelForTime(part2Released),
    wheelRewards: getActiveWheelRewards(serverTimeMs),
    part2WheelRewards: NEW_YEAR_PART2_WHEEL_REWARDS,
  };
}

function parseEventProgressDoc(
  userId: string,
  username: string,
  raw: Record<string, unknown> | null
): PlayerEventProgress {
  if (!raw) return createInitialEventProgress(userId, username);
  const rawCounts = raw.wheelRewardCounts;
  const wheelRewardCounts: Record<string, number> = {};
  if (rawCounts && typeof rawCounts === 'object' && !Array.isArray(rawCounts)) {
    for (const [k, v] of Object.entries(rawCounts as Record<string, unknown>)) {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      if (n > 0) wheelRewardCounts[k] = n;
    }
  }
  const boostMult = normalizeTempBoostMultiplier(raw.activeBoostMultiplier);
  return {
    userId,
    username:
      typeof raw.username === 'string' && raw.username.length >= 3 ? raw.username : username,
    fireworksBalance: Math.max(0, Math.floor(Number(raw.fireworksBalance || 0))),
    totalFireworksEarned: Math.max(0, Math.floor(Number(raw.totalFireworksEarned || 0))),
    totalFireworksSpent: Math.max(0, Math.floor(Number(raw.totalFireworksSpent || 0))),
    validatedEventClicks: Math.max(0, Math.floor(Number(raw.validatedEventClicks || 0))),
    rewardedClickCycles: Math.max(0, Math.floor(Number(raw.rewardedClickCycles || 0))),
    ownedEventCoinIds: Array.isArray(raw.ownedEventCoinIds)
      ? Array.from(new Set(raw.ownedEventCoinIds.map(String).filter((id) => EVENT_COIN_IDS.has(id))))
      : [],
    wheelSpinsCount: Math.max(0, Math.floor(Number(raw.wheelSpinsCount || 0))),
    wheelRewardCounts,
    activeBoostMultiplier: boostMult,
    activeBoostStartedAtMs: Math.max(0, Math.floor(Number(raw.activeBoostStartedAtMs || 0))),
    activeBoostExpiresAtMs: Math.max(0, Math.floor(Number(raw.activeBoostExpiresAtMs || 0))),
    lastClickRecordedAtMs: Math.max(0, Math.floor(Number(raw.lastClickRecordedAtMs || 0))),
    lastSpinAtMs: Math.max(0, Math.floor(Number(raw.lastSpinAtMs || 0))),
    updatedAtMs: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

function buildEventProgressFsFields(progress: PlayerEventProgress): Record<string, FsValue> {
  return toFsFields({
    userId: progress.userId,
    username: progress.username,
    fireworksBalance: progress.fireworksBalance,
    totalFireworksEarned: progress.totalFireworksEarned,
    totalFireworksSpent: progress.totalFireworksSpent,
    validatedEventClicks: progress.validatedEventClicks,
    rewardedClickCycles: progress.rewardedClickCycles,
    ownedEventCoinIds: progress.ownedEventCoinIds.slice(0, 20),
    wheelSpinsCount: progress.wheelSpinsCount,
    wheelRewardCounts: progress.wheelRewardCounts,
    activeBoostMultiplier: progress.activeBoostMultiplier,
    activeBoostStartedAtMs: progress.activeBoostStartedAtMs,
    activeBoostExpiresAtMs: progress.activeBoostExpiresAtMs,
    lastClickRecordedAtMs: progress.lastClickRecordedAtMs,
    lastSpinAtMs: progress.lastSpinAtMs,
  });
}

function buildEventTxFsWrite(tx: EventTransactionRecord): FsCommitWrite {
  return {
    update: {
      name: getFirestoreDocName(`eventTransactions/${tx.id}`),
      fields: toFsFields({
        id: tx.id,
        userId: tx.userId,
        username: tx.username,
        txType: tx.txType,
        rewardId: tx.rewardId,
        label: tx.label.slice(0, 140),
        fireworksDelta: tx.fireworksDelta,
        moneyDelta: tx.moneyDelta,
        coinId: tx.coinId,
        alreadyOwned: Boolean(tx.alreadyOwned),
        serverTimeMs: tx.serverTimeMs,
      }),
    },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    currentDocument: { exists: false },
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  const extraCorsOrigins = new Set(
    (process.env.ALLOWED_CORS_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter((s) => s.startsWith('https://'))
  );

  const isAllowedCorsOrigin = (origin: string): string | null => {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:') return null;
      const normalizedOrigin = parsed.origin;
      if (extraCorsOrigins.has(normalizedOrigin)) return normalizedOrigin;
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === 'itch.io' ||
        host.endsWith('.itch.io') ||
        host === 'itch.zone' ||
        host.endsWith('.itch.zone') ||
        host === 'hwcdn.net' ||
        host.endsWith('.hwcdn.net');
      return allowed ? normalizedOrigin : null;
    } catch {
      return null;
    }
  };

  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigin = typeof origin === 'string' ? isAllowedCorsOrigin(origin) : null;
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.append('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  app.use(
    express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: Buffer }).rawBody = buf;
      },
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  // Public payment readiness status (never returns any API key or merchant secret)
  app.get('/api/payments/status', (_req, res) => {
    res.json(pataGateway.getStatusPayload());
  });

  // Server-authoritative product catalog with locked USD prices
  app.get('/api/payments/products', (_req, res) => {
    res.json({ products: pataGateway.listProducts() });
  });

  // Server-verified auth session endpoint (binds UI identity and admin privileges strictly to verified UID)
  app.get('/api/auth/session', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({
        authenticated: false,
        uid: null,
        email: null,
        emailHash: null,
        emailVerified: false,
        signInProvider: null,
        isOwner: false,
      });
      return;
    }
    const isOwner = await isAuthorizedOwner(user);
    res.json({
      authenticated: true,
      uid: user.uid,
      email: user.email,
      emailHash: user.email ? computeEmailSha256(user.email) : null,
      emailVerified: user.emailVerified,
      signInProvider: user.signInProvider ?? null,
      isOwner,
    });
  });

  // Server-side registration preflight (validates UID, email presence, and username reservation without touching passwords)
  app.post('/api/auth/validate-registration', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ ok: false, reason: 'Please sign in before creating an account.' });
      return;
    }
    if (!user.email) {
      res.status(403).json({
        ok: false,
        reason: 'An email address is required on your authentication account.',
      });
      return;
    }

    const body = req.body as { username?: unknown } | undefined;
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      res.status(400).json({
        ok: false,
        reason: 'Username must be 3–20 characters using only letters, numbers, or underscores.',
      });
      return;
    }

    const key = username.toLowerCase();
    if (['guest', 'guestplayer', 'anonymous', 'anon', 'coinplayer', 'loading'].includes(key)) {
      res.status(400).json({
        ok: false,
        reason: 'Guest or placeholder usernames are not allowed. Choose a unique player username.',
      });
      return;
    }
    const isOwner = await isAuthorizedOwner(user);
    if (key === 'junior_owner' && !isOwner) {
      res.status(403).json({
        ok: false,
        reason: 'The username "junior_owner" is reserved exclusively for the verified site owner.',
      });
      return;
    }

    // Check public usernames/{key} registry directly from Firestore REST API
    if (FIREBASE_PROJECT_ID && FIRESTORE_DATABASE_ID) {
      try {
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_PROJECT_ID
        )}/databases/${encodeURIComponent(
          FIRESTORE_DATABASE_ID
        )}/documents/usernames/${encodeURIComponent(key)}`;
        const claimResp = await fetch(url, { method: 'GET' });
        if (claimResp.ok) {
          const claimData = (await claimResp.json()) as {
            fields?: { ownerId?: { stringValue?: string } };
          };
          const claimedByUid = claimData.fields?.ownerId?.stringValue;
          if (claimedByUid && claimedByUid !== user.uid) {
            res.status(409).json({
              ok: false,
              reason: `The username "${username}" is already taken. Please choose another.`,
            });
            return;
          }
        }
      } catch {
        // Fallback client Firestore transaction/batch rule still enforces uniqueness atomically
      }
    }

    res.json({
      ok: true,
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      emailHash: computeEmailSha256(user.email),
      username,
      isOwner,
    });
  });

  // Secure server-side diagnostic logging for auth/Firestore failures (never accepts or logs passwords)
  app.post('/api/logs/auth-error', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req).catch(() => null);
    const body = req.body as {
      context?: unknown;
      operationType?: unknown;
      path?: unknown;
      code?: unknown;
      summary?: unknown;
    } | undefined;

    const safeStr = (val: unknown, max = 140) =>
      typeof val === 'string' ? val.replace(/[\r\n\t]+/g, ' ').slice(0, max) : '';

    console.error('[auth-diagnostic]', {
      ts: new Date().toISOString(),
      uid: user?.uid || 'unauthenticated',
      emailVerified: user?.emailVerified ?? false,
      signInProvider: user?.signInProvider ?? null,
      context: safeStr(body?.context, 60),
      operationType: safeStr(body?.operationType, 20),
      path: safeStr(body?.path, 120),
      code: safeStr(body?.code, 60),
      summary: safeStr(body?.summary, 180),
    });

    res.status(204).end();
  });

  // Payment records scoped to owning player (or full list for verified owner admin)
  app.get('/api/payments/records', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({ ok: false, reason: 'Sign in required to view payment records.' });
      return;
    }
    const isAdminOwner = await isAuthorizedOwner(user);
    res.json({
      ok: true,
      records: pataGateway.listRecordsForUser(user.uid, isAdminOwner),
      logs: isAdminOwner ? pataGateway.getLogs(50) : undefined,
    });
  });

  // Prepare official Pata checkout widget session backed by server-locked PaymentRecord (no secrets exposed)
  app.post('/api/payments/pata/prepare-widget', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        reason: 'Please sign in with a verified account before starting checkout.',
      });
      return;
    }

    const body = req.body as { productId?: unknown; username?: unknown } | undefined;
    const productId = typeof body?.productId === 'string' ? body.productId : '';
    const username =
      typeof body?.username === 'string'
        ? body.username.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20)
        : `Player_${user.uid.slice(0, 6)}`;

    const result = pataGateway.prepareWidgetCheckout({
      userId: user.uid,
      username,
      productId,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({
        ok: false,
        reason: result.reason,
        missingEnvVars: result.missingEnvVars,
      });
      return;
    }

    res.status(result.statusCode).json({
      ok: true,
      reference: result.record.reference,
      transactionId: result.record.transactionId,
      merchantId: result.merchantId,
      widgetScriptUrl: result.widgetScriptUrl,
      productId: result.product.id,
      productName: result.product.name,
      amount: result.product.amountUsd,
      currency: result.product.currency,
      record: result.record,
    });
  });

  // Initiate secure Pata Payments checkout session (ignores any client-supplied price/currency)
  app.post('/api/payments/pata/create-checkout', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        reason: 'Please sign in with a verified account before initiating checkout.',
      });
      return;
    }

    const body = req.body as { productId?: unknown; username?: unknown } | undefined;
    const productId = typeof body?.productId === 'string' ? body.productId : '';
    const username =
      typeof body?.username === 'string'
        ? body.username.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20)
        : `Player_${user.uid.slice(0, 6)}`;

    const result = await pataGateway.createCheckout({
      userId: user.uid,
      username,
      email: user.email,
      productId,
      returnBaseUrl: process.env.APP_URL,
    });

    if (!result.ok) {
      res.status(result.statusCode).json({
        ok: false,
        reason: result.reason,
        missingEnvVars: result.missingEnvVars,
      });
      return;
    }

    res.status(result.statusCode).json({
      ok: true,
      reference: result.record.reference,
      transactionId: result.record.transactionId,
      checkoutUrl: result.checkoutUrl,
      record: result.record,
    });
  });

  // Direct server-side payment status verification (never trusts frontend query params)
  app.get('/api/payments/pata/verify/:reference', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({ ok: false, reason: 'Sign in required to verify payment status.' });
      return;
    }
    const reference = String(req.params.reference || '').trim();
    const isAdminOwner = await isAuthorizedOwner(user);
    const result = await pataGateway.verifyPaymentWithProvider({
      reference,
      requesterUid: user.uid,
      isAdminOwner,
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, reason: result.reason });
      return;
    }
    res.json({ ok: true, record: result.record });
  });

  // Pata Payments webhook receiver (raw-body HMAC-SHA256 verification + direct re-verify + replay guard)
  app.post('/api/payments/pata/webhook', async (req, res) => {
    const cfg = readPataConfigFromEnv(process.env);
    const sigRaw = req.headers[cfg.webhookSignatureHeader];
    const signatureHeader = typeof sigRaw === 'string' ? sigRaw : undefined;
    const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;

    const result = await pataGateway.processWebhook({
      rawBody,
      signatureHeader,
      body: (req.body as Record<string, unknown> | undefined),
    });

    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, reason: result.reason });
      return;
    }
    res.status(result.statusCode).json({
      ok: true,
      reference: result.record?.reference,
      paymentStatus: result.record?.paymentStatus,
      deliveryStatus: result.record?.deliveryStatus,
    });
  });

  // Server-side cryptographic verification for Admin Panel access (verifies Firebase ID token RS256 signature + original owner UID)
  app.get('/api/admin/verify', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ authorized: false, reason: 'Valid Firebase session required.' });
      return;
    }
    const isAuthorized = await isAuthorizedOwner(user);
    if (!isAuthorized) {
      res.status(403).json({ authorized: false, reason: 'Administrator access denied.' });
      return;
    }
    res.json({
      authorized: true,
      uid: user.uid,
      emailVerified: true,
      verifiedAtMs: Date.now(),
    });
  });

  // Server-side validation helper for admin-initiated action payloads (still strictly gated by ID token + owner UID + Firestore rules)
  app.post('/api/admin/validate-action', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!(await isAuthorizedOwner(user))) {
      res.status(403).json({ ok: false, reason: 'Administrator access denied.' });
      return;
    }

    const body = req.body as { action?: unknown; amount?: unknown; reason?: unknown } | undefined;
    const action = typeof body?.action === 'string' ? body.action : '';
    const allowedActions = new Set(['give', 'ban', 'unban', 'reset_player', 'announcement', 'config']);
    if (!allowedActions.has(action)) {
      res.status(400).json({ ok: false, reason: 'Unsupported admin action.' });
      return;
    }
    if (body?.amount !== undefined) {
      if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || body.amount < 0 || body.amount > 1e15) {
        res.status(400).json({ ok: false, reason: 'Invalid numeric grant amount.' });
        return;
      }
    }
    if (body?.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 300)) {
      res.status(400).json({ ok: false, reason: 'Reason text exceeds maximum length.' });
      return;
    }

    res.json({
      ok: true,
      adminUid: user!.uid,
      validatedAtMs: Date.now(),
    });
  });

  // Server-verified authorization & canonical payload endpoint for Restart Player Progress.
  // Verifies RS256 Firebase ID token + original owner UID and enforces exact "RESET" confirmation.
  app.post('/api/admin/reset-player', async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ ok: false, reason: 'Valid Firebase session required.' });
      return;
    }
    if (!(await isAuthorizedOwner(user))) {
      res.status(403).json({ ok: false, reason: 'Only the verified owner account may reset players.' });
      return;
    }

    const body = req.body as {
      targetUsername?: unknown;
      targetUserId?: unknown;
      confirmation?: unknown;
      confirmedStep?: unknown;
    } | undefined;

    const targetUsername = typeof body?.targetUsername === 'string' ? body.targetUsername.trim() : '';
    const targetUserId = typeof body?.targetUserId === 'string' ? body.targetUserId.trim() : '';
    const confirmation = typeof body?.confirmation === 'string' ? body.confirmation.trim() : '';
    const confirmedStep = body?.confirmedStep === true;

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(targetUsername)) {
      res.status(400).json({ ok: false, reason: 'Valid target username is required.' });
      return;
    }
    if (!targetUserId || targetUserId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(targetUserId)) {
      res.status(400).json({ ok: false, reason: 'Valid target player ID is required.' });
      return;
    }
    if (!confirmedStep || confirmation !== 'RESET') {
      res.status(400).json({
        ok: false,
        reason: 'Second confirmation and exact typed confirmation "RESET" are required.',
      });
      return;
    }

    const isSelfReset = targetUserId === user.uid;
    const nowMs = Date.now();
    const categoriesReset = [
      'Money balance',
      'Lifetime & run earnings',
      'Total clicks',
      'Click & MPS upgrades',
      'Regular purchased coins & equipped coin',
      'Rebirth count & progress',
      'Achievements',
      'Daily rewards & streak',
      'Leaderboard ranking stats',
    ];

    res.json({
      ok: true,
      adminUid: user.uid,
      adminUsername: 'junior_owner',
      targetUserId,
      targetUsername,
      isSelfReset,
      authorizedAtMs: nowMs,
      categoriesReset,
      resetState: {
        balance: 0,
        lifetimeEarnings: 0,
        runEarnings: 0,
        totalClicks: 0,
        clickUpgradeLevels: {},
        mpsUpgradeLevels: {},
        equippedCoinId: 'bronze_starter',
        claimedAchievementIds: [],
        rebirthCount: 0,
        loginStreak: 0,
        lastDailyClaimDate: '',
        lastSavedAtMs: nowMs,
      },
      signature: signReceipt({
        action: 'reset_player',
        adminUid: user.uid,
        targetUserId,
        authorizedAtMs: nowMs,
      }),
    });
  });

  app.post('/api/validate-progress', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    if (!tokenUser) {
      res.status(401).json({
        accepted: false,
        reason: 'Authentication required. Please sign in with a registered account.',
      });
      return;
    }
    const verifiedUid = tokenUser.uid;

    const body = req.body as { ownerId?: unknown; previous?: unknown; next?: unknown } | undefined;
    if (typeof body?.ownerId !== 'string' || body.ownerId !== verifiedUid) {
      res.status(403).json({
        accepted: false,
        reason: 'Account UID mismatch on progress sync.',
      });
      return;
    }
    if (!body || !isValidSnapshot(body.next)) {
      res.status(400).json({
        accepted: false,
        reason: 'Invalid progress snapshot payload.',
      });
      return;
    }

    const next = body.next;
    const now = Date.now();
    const part2Released = isNewYearPart2Released(now);
    const effectiveMaxRebirth = getMaxRebirthLevelForTime(part2Released);

    if (!part2Released && next.ownedCoinIds.some((id) => getCoinById(id).part2Only === true)) {
      res.status(403).json({
        accepted: false,
        reason: 'New Year Part 2 coins unlock on December 31, 2026 at 00:00 Botswana time.',
      });
      return;
    }

    if (next.lifetimeEarnings + 0.01 < next.runEarnings) {
      res.status(400).json({
        accepted: false,
        reason: 'Lifetime earnings cannot be lower than current run earnings.',
      });
      return;
    }

    if (next.balance > next.lifetimeEarnings + 1) {
      res.status(400).json({
        accepted: false,
        reason: 'Balance cannot exceed lifetime earnings.',
      });
      return;
    }

    let maxAllowedDelta = 50000;

    if (body.previous !== null && body.previous !== undefined) {
      if (!isValidSnapshot(body.previous)) {
        res.status(400).json({
          accepted: false,
          reason: 'Invalid baseline progress snapshot.',
        });
        return;
      }

      const prev = body.previous;
      if (next.lifetimeEarnings + 0.001 < prev.lifetimeEarnings) {
        res.status(400).json({
          accepted: false,
          reason: 'Lifetime earnings cannot decrease.',
        });
        return;
      }
      if (next.totalClicks < prev.totalClicks) {
        res.status(400).json({
          accepted: false,
          reason: 'Click count cannot decrease.',
        });
        return;
      }
      if (next.rebirthCount < prev.rebirthCount || next.rebirthCount > prev.rebirthCount + 1) {
        res.status(400).json({
          accepted: false,
          reason: 'Invalid rebirth progression step.',
        });
        return;
      }
      if (next.rebirthCount === prev.rebirthCount + 1) {
        if (isMaxRebirthLevel(prev.rebirthCount, effectiveMaxRebirth)) {
          res.status(400).json({
            accepted: false,
            reason: part2Released
              ? 'MAX REBIRTH reached (Level 15). More rebirths coming soon!'
              : 'Rebirths 11–15 unlock on December 31, 2026 at 00:00 Botswana time.',
          });
          return;
        }
        const required = getNextRebirthThreshold(prev.rebirthCount, effectiveMaxRebirth);
        if (prev.balance < required) {
          res.status(400).json({
            accepted: false,
            reason: 'Insufficient money to rebirth.',
          });
          return;
        }
      }

      const elapsedSeconds = Math.max(1, (now - prev.lastSavedAtMs) / 1000);
      maxAllowedDelta = computeMaxPlausibleEarningsDelta(prev, next, elapsedSeconds);
      const delta = next.lifetimeEarnings - prev.lifetimeEarnings;
      if (delta > maxAllowedDelta) {
        const isOwner = await isAuthorizedOwner(tokenUser);
        if (!isOwner) {
          res.status(400).json({
            accepted: false,
            reason: 'Earnings increased faster than permitted by game rules.',
          });
          return;
        }
      }
    }

    const receiptBody = {
      accepted: true,
      maxAllowedDelta: Math.round(maxAllowedDelta * 100) / 100,
      serverTimeMs: now,
    };

    res.json({
      ...receiptBody,
      signature: signReceipt(receiptBody),
    });
  });

  // ==========================================================================
  // Authoritative Coin Equip Endpoint (reconciles event coin ownership too)
  // ==========================================================================

  app.post('/api/coins/equip', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Please sign in to equip coins.' });
      return;
    }

    const body = req.body as { coinId?: unknown } | undefined;
    const coinId = typeof body?.coinId === 'string' ? body.coinId.trim() : '';
    if (!coinId || !VALID_COIN_IDS.has(coinId)) {
      res.status(400).json({ ok: false, reason: 'Invalid or unknown coin ID.' });
      return;
    }

    const coinDef = getCoinById(coinId);
    const serverTimeMs = Date.now();
    if (coinDef.part2Only && !isNewYearPart2Released(serverTimeMs)) {
      res.status(403).json({
        ok: false,
        reason: `${coinDef.name} unlocks with New Year's Part 2 on December 31, 2026 (00:00 Botswana time).`,
      });
      return;
    }
    const uid = tokenUser.uid;

    const [playerRes, eventRes, lbRes, gameCfgRes] = await Promise.all([
      fsGetDoc(`players/${uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${uid}`, bearerToken).catch(() => ({
        exists: false,
        data: null as Record<string, unknown> | null,
        updateTime: undefined,
      })),
      fsGetDoc(`leaderboard/${uid}`, bearerToken).catch(() => ({
        exists: false,
        data: null as Record<string, unknown> | null,
        updateTime: undefined,
      })),
      fsGetDoc('gameConfig/global').catch(() => ({
        exists: false,
        data: null as Record<string, unknown> | null,
      })),
    ]);

    if (playerRes.errorStatus === 403) {
      res.status(403).json({ ok: false, reason: 'You do not have permission to update this account.' });
      return;
    }
    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: 'Player save not found. Please refresh and try again.' });
      return;
    }

    const playerData = playerRes.data;
    const username =
      typeof playerData.username === 'string' && playerData.username.length >= 3
        ? playerData.username
        : `Player_${uid.slice(0, 6)}`;

    const playerOwnedCoins = Array.isArray(playerData.ownedCoinIds)
      ? Array.from(new Set(playerData.ownedCoinIds.map(String).filter((id) => VALID_COIN_IDS.has(id))))
      : ['bronze_starter'];
    if (!playerOwnedCoins.includes('bronze_starter')) {
      playerOwnedCoins.unshift('bronze_starter');
    }

    const eventProgress = parseEventProgressDoc(uid, username, eventRes.data);
    const ownedInPlayer = playerOwnedCoins.includes(coinId);
    const ownedInEvent = EVENT_COIN_IDS.has(coinId) && eventProgress.ownedEventCoinIds.includes(coinId);

    if (!ownedInPlayer && !ownedInEvent) {
      res.status(403).json({
        ok: false,
        reason: `You don't own ${coinDef.name} yet.`,
      });
      return;
    }

    const nextOwnedCoins = [...playerOwnedCoins];
    let reconciledFromEvent = false;
    if (!ownedInPlayer && ownedInEvent) {
      if (nextOwnedCoins.length >= 30) {
        res.status(400).json({
          ok: false,
          reason: `Could not add ${coinDef.name} to your inventory because the coin slot limit (30) is full.`,
        });
        return;
      }
      nextOwnedCoins.push(coinId);
      reconciledFromEvent = true;
    }

    const cfgData = gameCfgRes.exists ? gameCfgRes.data : null;
    const activeEventMult =
      cfgData?.eventActive === true &&
      typeof cfgData.eventMultiplier === 'number' &&
      Number.isFinite(cfgData.eventMultiplier) &&
      cfgData.eventMultiplier >= 1 &&
      cfgData.eventMultiplier <= 10
        ? cfgData.eventMultiplier
        : 1;
    const activeTempBoostMult = getActiveTempBoostMultiplier(eventProgress, serverTimeMs);

    const mpsUpgradeLevels =
      playerData.mpsUpgradeLevels && typeof playerData.mpsUpgradeLevels === 'object'
        ? (playerData.mpsUpgradeLevels as Record<string, number>)
        : {};
    const rebirthCount = Math.max(0, Math.floor(Number(playerData.rebirthCount || 0)));
    const lifetimeEarnings = Math.max(0, Number(playerData.lifetimeEarnings || 0));
    const maxLifetimeEarnings = Math.max(
      lifetimeEarnings,
      Number(playerData.maxLifetimeEarnings || 0)
    );
    const isVerifiedOwner = playerData.isVerifiedOwner === true;

    const nextMps = getEffectiveMps(
      {
        mpsUpgradeLevels,
        equippedCoinId: coinId,
        rebirthCount,
        hasDoubleMoney: playerData.hasDoubleMoney === true,
      },
      activeEventMult,
      activeTempBoostMult
    );

    const writes: FsCommitWrite[] = [
      {
        update: {
          name: getFirestoreDocName(`players/${uid}`),
          fields: toFsFields({
            ownedCoinIds: nextOwnedCoins,
            equippedCoinId: coinId,
            moneyPerSecond: nextMps,
          }),
        },
        updateMask: { fieldPaths: ['ownedCoinIds', 'equippedCoinId', 'moneyPerSecond'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: playerRes.updateTime },
      },
    ];

    if (lbRes.exists && lbRes.updateTime) {
      writes.push({
        update: {
          name: getFirestoreDocName(`leaderboard/${uid}`),
          fields: toFsFields({
            username,
            lifetimeEarnings,
            maxLifetimeEarnings,
            moneyPerSecond: nextMps,
            rebirthCount,
            equippedCoinId: coinId,
            coinsOwned: nextOwnedCoins.length,
            isVerifiedOwner,
          }),
        },
        updateMask: {
          fieldPaths: [
            'username',
            'lifetimeEarnings',
            'maxLifetimeEarnings',
            'moneyPerSecond',
            'rebirthCount',
            'equippedCoinId',
            'coinsOwned',
            'isVerifiedOwner',
          ],
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: lbRes.updateTime },
      });
    } else {
      writes.push({
        update: {
          name: getFirestoreDocName(`leaderboard/${uid}`),
          fields: toFsFields({
            userId: uid,
            username,
            lifetimeEarnings,
            maxLifetimeEarnings,
            moneyPerSecond: nextMps,
            rebirthCount,
            equippedCoinId: coinId,
            coinsOwned: nextOwnedCoins.length,
            isVerifiedOwner,
          }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      });
    }

    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      console.error('[coin-equip-commit-error]', commitRes.status, uid, commitRes.errorText?.slice(0, 300));
      if (commitRes.status === 409) {
        res.status(409).json({
          ok: false,
          code: 'conflict',
          reason: 'Your account updated at the same time. Please try equipping again.',
        });
        return;
      }
      if (commitRes.status === 403) {
        res.status(403).json({
          ok: false,
          code: 'permission_denied',
          reason: `Could not save ${coinDef.name} due to account permissions. Please refresh or sign back in.`,
        });
        return;
      }
      res.status(500).json({
        ok: false,
        code: 'commit_failed',
        reason: `Failed to equip ${coinDef.name}. Please try again.`,
      });
      return;
    }

    res.json({
      ok: true,
      equippedCoinId: coinId,
      ownedCoinIds: nextOwnedCoins,
      moneyPerSecond: nextMps,
      multiplier: coinDef.multiplier,
      reconciledFromEvent,
      serverTimeMs,
    });
  });

  // ==========================================================================
  // Authoritative Atomic Rebirth Endpoint (exact 10-tier table, cap Level 10)
  // ==========================================================================

  app.post('/api/rebirth', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Please sign in to rebirth.' });
      return;
    }

    const body = req.body as { expectedCurrentRebirthCount?: unknown } | undefined;
    const hasExpected =
      body !== undefined &&
      body.expectedCurrentRebirthCount !== undefined &&
      body.expectedCurrentRebirthCount !== null;
    const expectedRebirthCount = hasExpected
      ? Math.floor(Number(body.expectedCurrentRebirthCount))
      : null;
    if (
      hasExpected &&
      (expectedRebirthCount === null ||
        !Number.isInteger(expectedRebirthCount) ||
        expectedRebirthCount < 0 ||
        expectedRebirthCount > MAX_REBIRTH_LEVEL + 100)
    ) {
      res.status(400).json({ ok: false, reason: 'Invalid rebirth request.' });
      return;
    }

    const uid = tokenUser.uid;
    if (rebirthInFlightUids.has(uid)) {
      res.status(409).json({
        ok: false,
        code: 'rebirth_in_progress',
        reason: 'A rebirth is already being processed. Please wait.',
      });
      return;
    }

    rebirthInFlightUids.add(uid);
    try {
      const serverTimeMs = Date.now();
      const part2Released = isNewYearPart2Released(serverTimeMs);
      const effectiveMaxRebirth = getMaxRebirthLevelForTime(part2Released);
      const [playerRes, lbRes] = await Promise.all([
        fsGetDoc(`players/${uid}`, bearerToken),
        fsGetDoc(`leaderboard/${uid}`, bearerToken).catch(() => ({
          exists: false,
          data: null as Record<string, unknown> | null,
          updateTime: undefined,
        })),
      ]);

      if (playerRes.errorStatus === 403) {
        res.status(403).json({
          ok: false,
          reason: 'You do not have permission to rebirth this account.',
        });
        return;
      }
      if (playerRes.errorStatus && playerRes.errorStatus !== 404) {
        const status = playerRes.errorStatus === 504 ? 504 : 503;
        res.status(status).json({
          ok: false,
          code: status === 504 ? 'timeout' : 'upstream_unavailable',
          reason: 'Could not reach the save database to verify rebirth. No progress was lost.',
        });
        return;
      }
      if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
        res.status(404).json({
          ok: false,
          reason: 'Player save not found. Please refresh and try again.',
        });
        return;
      }

      const playerData = playerRes.data;
      const currentRebirthCount = Math.max(0, Math.floor(Number(playerData.rebirthCount || 0)));

      if (expectedRebirthCount !== null && expectedRebirthCount !== currentRebirthCount) {
        res.status(409).json({
          ok: false,
          code: 'already_rebirthed',
          reason: 'Your rebirth level already changed. Please refresh and try again.',
          rebirthCount: currentRebirthCount,
          rebirthMultiplier: getRebirthMultiplier(currentRebirthCount),
        });
        return;
      }

      if (isMaxRebirthLevel(currentRebirthCount, effectiveMaxRebirth)) {
        res.status(400).json({
          ok: false,
          code: 'max_rebirth',
          reason: part2Released
            ? 'MAX REBIRTH reached (Level 15 · x16 EVERYTHING). More rebirths coming soon!'
            : 'MAX REBIRTH reached (Level 10 · x11 EVERYTHING). Rebirths 11–15 unlock Dec 31, 2026 (00:00 Botswana time)!',
          rebirthCount: currentRebirthCount,
          rebirthMultiplier: getRebirthMultiplier(currentRebirthCount),
          maxRebirthLevel: effectiveMaxRebirth,
        });
        return;
      }

      const nextTier = getNextRebirthTier(currentRebirthCount, effectiveMaxRebirth);
      if (!nextTier) {
        res.status(400).json({
          ok: false,
          code: 'max_rebirth',
          reason: part2Released
            ? 'MAX REBIRTH reached (Level 15 · x16 EVERYTHING). More rebirths coming soon!'
            : 'MAX REBIRTH reached (Level 10 · x11 EVERYTHING). Rebirths 11–15 unlock Dec 31, 2026 (00:00 Botswana time)!',
          maxRebirthLevel: effectiveMaxRebirth,
        });
        return;
      }

      const serverBalance = Math.max(0, Number(playerData.balance || 0));
      if (!Number.isFinite(serverBalance) || serverBalance < nextTier.requiredMoney) {
        const missing = Math.max(0, nextTier.requiredMoney - serverBalance);
        res.status(400).json({
          ok: false,
          code: 'insufficient_money',
          reason: `Insufficient money to rebirth. You still need $${missing.toLocaleString('en-US', { maximumFractionDigits: 2 })}.`,
          requiredMoney: nextTier.requiredMoney,
          currentBalance: serverBalance,
        });
        return;
      }

      const nextRebirthCount = nextTier.level;
      const nextRebirthMult = nextTier.multiplier;
      const username =
        typeof playerData.username === 'string' && playerData.username.length >= 3
          ? playerData.username
          : `Player_${uid.slice(0, 6)}`;
      const lifetimeEarnings = Math.max(0, Number(playerData.lifetimeEarnings || 0));
      const maxLifetimeEarnings = Math.max(
        lifetimeEarnings,
        serverBalance,
        Number(playerData.maxLifetimeEarnings || 0)
      );
      const ownedCoinIds = Array.isArray(playerData.ownedCoinIds)
        ? Array.from(new Set(playerData.ownedCoinIds.map(String)))
        : ['bronze_starter'];
      const equippedCoinId =
        typeof playerData.equippedCoinId === 'string' && ownedCoinIds.includes(playerData.equippedCoinId)
          ? playerData.equippedCoinId
          : ownedCoinIds[0] || 'bronze_starter';
      const isVerifiedOwner = playerData.isVerifiedOwner === true;

      // Upgrades reset to {} -> effective MPS resets to 0
      const nextMps = 0;

      const writes: FsCommitWrite[] = [
        {
          update: {
            name: getFirestoreDocName(`players/${uid}`),
            fields: toFsFields({
              balance: 0,
              runEarnings: 0,
              clickUpgradeLevels: {},
              mpsUpgradeLevels: {},
              rebirthCount: nextRebirthCount,
              moneyPerSecond: nextMps,
              maxLifetimeEarnings,
              lastSavedAtMs: serverTimeMs,
            }),
          },
          updateMask: {
            fieldPaths: [
              'balance',
              'runEarnings',
              'clickUpgradeLevels',
              'mpsUpgradeLevels',
              'rebirthCount',
              'moneyPerSecond',
              'maxLifetimeEarnings',
              'lastSavedAtMs',
            ],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { updateTime: playerRes.updateTime },
        },
      ];

      if (lbRes.exists && lbRes.updateTime) {
        writes.push({
          update: {
            name: getFirestoreDocName(`leaderboard/${uid}`),
            fields: toFsFields({
              username,
              lifetimeEarnings,
              maxLifetimeEarnings,
              moneyPerSecond: nextMps,
              rebirthCount: nextRebirthCount,
              equippedCoinId,
              coinsOwned: Math.max(1, ownedCoinIds.length),
              isVerifiedOwner,
            }),
          },
          updateMask: {
            fieldPaths: [
              'username',
              'lifetimeEarnings',
              'maxLifetimeEarnings',
              'moneyPerSecond',
              'rebirthCount',
              'equippedCoinId',
              'coinsOwned',
              'isVerifiedOwner',
            ],
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { updateTime: lbRes.updateTime },
        });
      } else {
        writes.push({
          update: {
            name: getFirestoreDocName(`leaderboard/${uid}`),
            fields: toFsFields({
              userId: uid,
              username,
              lifetimeEarnings,
              maxLifetimeEarnings,
              moneyPerSecond: nextMps,
              rebirthCount: nextRebirthCount,
              equippedCoinId,
              coinsOwned: Math.max(1, ownedCoinIds.length),
              isVerifiedOwner,
            }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          currentDocument: { exists: false },
        });
      }

      const commitRes = await fsCommitWrites(writes, bearerToken);
      if (!commitRes.ok) {
        console.error('[rebirth-commit-error]', commitRes.status, uid, commitRes.errorText?.slice(0, 300));
        if (commitRes.status === 409) {
          res.status(409).json({
            ok: false,
            code: 'conflict',
            reason: 'Your account updated at the same time. Please try rebirthing again.',
          });
          return;
        }
        if (commitRes.status === 403) {
          res.status(403).json({
            ok: false,
            code: 'permission_denied',
            reason: 'Could not complete rebirth due to account permissions. Please refresh or sign back in.',
          });
          return;
        }
        if (commitRes.status === 503 || commitRes.status === 504) {
          res.status(commitRes.status).json({
            ok: false,
            code: commitRes.status === 504 ? 'timeout' : 'upstream_unavailable',
            reason: 'Cloud save service timed out during rebirth. No progress was lost.',
          });
          return;
        }
        res.status(500).json({
          ok: false,
          code: 'commit_failed',
          reason: 'Rebirth failed to save. No progress was lost.',
        });
        return;
      }

      res.json({
        ok: true,
        rebirthCount: nextRebirthCount,
        rebirthMultiplier: nextRebirthMult,
        isMaxRebirth: nextRebirthCount >= effectiveMaxRebirth,
        maxRebirthLevel: effectiveMaxRebirth,
        balance: 0,
        runEarnings: 0,
        clickUpgradeLevels: {},
        mpsUpgradeLevels: {},
        moneyPerSecond: nextMps,
        maxLifetimeEarnings,
        serverTimeMs,
      });
    } finally {
      rebirthInFlightUids.delete(uid);
    }
  });

  // ==========================================================================
  // Fast Diff-Based Atomic Progress Save Endpoint
  // ==========================================================================

  app.post('/api/save-progress', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, code: 'unauthenticated', reason: 'Please sign in to save progress.' });
      return;
    }

    const uid = tokenUser.uid;
    const body = req.body as {
      saveTxId?: unknown;
      ownerId?: unknown;
      next?: unknown;
      base?: unknown;
    } | undefined;

    if (typeof body?.ownerId !== 'string' || body.ownerId !== uid) {
      res.status(403).json({ ok: false, code: 'uid_mismatch', reason: 'Account UID mismatch on save.' });
      return;
    }

    const saveTxId = typeof body.saveTxId === 'string' ? body.saveTxId.trim() : '';
    if (saveTxId && !SAFE_TX_ID_REGEX.test(saveTxId)) {
      res.status(400).json({ ok: false, code: 'invalid_tx', reason: 'Invalid save transaction ID.' });
      return;
    }

    const cacheKey = saveTxId ? `${uid}:${saveTxId}` : '';
    const nowMs = Date.now();
    if (cacheKey) {
      const cached = recentSaveTxCache.get(cacheKey);
      if (cached && cached.expiresAtMs > nowMs) {
        res.json({ ...cached.payload, deduplicated: true });
        return;
      }
    }

    if (!isValidSnapshot(body.next)) {
      res.status(400).json({ ok: false, code: 'invalid_payload', reason: 'Invalid progress save payload.' });
      return;
    }

    const rawNext = body.next as unknown as Record<string, unknown>;
    const rawBase =
      body.base && typeof body.base === 'object' && isValidSnapshot(body.base)
        ? (body.base as unknown as Record<string, unknown>)
        : null;

    if (saveInFlightUids.has(uid) || rebirthInFlightUids.has(uid)) {
      res.status(409).json({
        ok: false,
        code: 'conflict',
        reason: 'Another save is finishing — retrying shortly.',
      });
      return;
    }

    saveInFlightUids.add(uid);
    try {
      const cfg = await fetchCachedGlobalEventMultiplier();
      let ownerResolution = await resolveAuthorizedOwnerUid();
      let ownerSession = await isAuthorizedOwner(tokenUser);

      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 65 * attempt));
          ownerResolution = await resolveAuthorizedOwnerUid();
          ownerSession = await isAuthorizedOwner(tokenUser);
        }

        const [playerRes, lbRes, eventRes] = await Promise.all([
          fsGetDoc(`players/${uid}`, bearerToken),
          fsGetDoc(`leaderboard/${uid}`, bearerToken).catch(() => ({
            exists: false,
            data: null as Record<string, unknown> | null,
            updateTime: undefined,
          })),
          fsGetDoc(`newYearEvent/${uid}`, bearerToken).catch(() => ({
            exists: false,
            data: null as Record<string, unknown> | null,
            updateTime: undefined,
          })),
        ]);

        if (playerRes.errorStatus === 401) {
          res.status(401).json({
            ok: false,
            code: 'unauthenticated',
            reason: 'Your session token expired. Refreshing session...',
          });
          return;
        }
        if (playerRes.errorStatus === 403) {
          console.error('[save-progress-get-403]', uid, playerRes.errorText?.slice(0, 300));
          res.status(403).json({
            ok: false,
            code: 'permission_denied',
            firebaseCode: 'PERMISSION_DENIED',
            reason: 'Permission denied while reading account save.',
          });
          return;
        }
        if (playerRes.errorStatus && playerRes.errorStatus !== 404) {
          const status = playerRes.errorStatus === 504 ? 504 : 503;
          res.status(status).json({
            ok: false,
            code: status === 504 ? 'timeout' : 'upstream_unavailable',
            reason: 'Save failed — retrying...',
          });
          return;
        }
        if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
          res.status(404).json({
            ok: false,
            code: 'not_initialized',
            reason: 'Cloud save document is not initialized yet.',
          });
          return;
        }

        const sData = playerRes.data;
        const lData = lbRes.exists && lbRes.data ? lbRes.data : null;
        const serverTimeMs = Date.now();

        const serverUsername =
          typeof sData.username === 'string' && sData.username.length >= 3
            ? sData.username
            : `Player_${uid.slice(0, 6)}`;
        // Never downgrade existing verified owner on transient usernames/junior_owner lookup outage
        const transientOwnerPreserved =
          !ownerResolution.ok &&
          tokenUser.emailVerified &&
          tokenUser.email === AUTHORIZED_OWNER_EMAIL &&
          sData.isVerifiedOwner === true &&
          serverUsername === 'junior_owner';
        const effectiveOwnerSession = ownerSession || transientOwnerPreserved;
        const finalIsVerifiedOwner =
          effectiveOwnerSession &&
          (sData.isVerifiedOwner === true || serverUsername.toLowerCase() === 'junior_owner');
        const finalUsername =
          finalIsVerifiedOwner && serverUsername.toLowerCase() === 'junior_owner'
            ? 'junior_owner'
            : serverUsername;

        const serverHasDoubleMoney = sData.hasDoubleMoney === true;
        const serverPremiumPurchases = Array.isArray(sData.premiumPurchases)
          ? Array.from(new Set(sData.premiumPurchases.map(String)))
          : [];
        const rawServerOwnedList = Array.isArray(sData.ownedCoinIds)
          ? sData.ownedCoinIds.map(String)
          : [];
        const serverOwnedCoins = Array.from(
          new Set(rawServerOwnedList.filter((id) => VALID_COIN_IDS.has(id)))
        );
        if (!serverOwnedCoins.includes('bronze_starter')) {
          serverOwnedCoins.unshift('bronze_starter');
        }

        const eventProgress = parseEventProgressDoc(uid, finalUsername, eventRes.data);
        const part2Released = isNewYearPart2Released(serverTimeMs);
        const isReleasedCoinId = (id: string) => part2Released || getCoinById(id).part2Only !== true;
        const serverEventCoins = eventProgress.ownedEventCoinIds.filter(
          (id) => EVENT_COIN_IDS.has(id) && isReleasedCoinId(id)
        );
        const protectedServerCoins = new Set<string>([
          ...serverOwnedCoins.filter(
            (id) => (PREMIUM_COIN_ID_SET.has(id) || EVENT_COIN_IDS.has(id)) && isReleasedCoinId(id)
          ),
          ...serverEventCoins,
        ]);

        // Preserve exact raw Firestore numbers so monotonic rules (>= existing()) never fail from round-down drift
        const rawServerBalance =
          typeof sData.balance === 'number' && Number.isFinite(sData.balance)
            ? Math.max(0, sData.balance)
            : 0;
        const rawServerRun =
          typeof sData.runEarnings === 'number' && Number.isFinite(sData.runEarnings)
            ? Math.max(0, sData.runEarnings)
            : 0;
        const rawServerLifetime =
          typeof sData.lifetimeEarnings === 'number' && Number.isFinite(sData.lifetimeEarnings)
            ? Math.max(0, sData.lifetimeEarnings)
            : 0;
        const rawServerMaxLifetime =
          typeof sData.maxLifetimeEarnings === 'number' && Number.isFinite(sData.maxLifetimeEarnings)
            ? Math.max(0, sData.maxLifetimeEarnings)
            : 0;
        const rawLbLifetime =
          lData && typeof lData.lifetimeEarnings === 'number' && Number.isFinite(lData.lifetimeEarnings)
            ? Math.max(0, lData.lifetimeEarnings)
            : 0;
        const rawLbMaxLifetime =
          lData && typeof lData.maxLifetimeEarnings === 'number' && Number.isFinite(lData.maxLifetimeEarnings)
            ? Math.max(0, lData.maxLifetimeEarnings)
            : 0;

        const serverBalance = rawServerBalance;
        const serverRun = rawServerRun;
        const monotonicLifetimeFloor = effectiveOwnerSession
          ? Math.max(rawServerLifetime, rawServerRun)
          : Math.max(rawServerLifetime, rawLbLifetime, rawServerRun);
        const serverLifetime = Math.max(rawServerLifetime, rawServerRun);
        const serverMaxLifetime = Math.max(
          rawServerMaxLifetime,
          rawLbMaxLifetime,
          monotonicLifetimeFloor,
          serverBalance
        );
        const serverClicks = Math.max(0, Math.floor(Number(sData.totalClicks || 0)));
        const serverRebirthCount = Math.max(0, Math.floor(Number(sData.rebirthCount || 0)));
        const serverClickLevels = sanitizeLevelMap(sData.clickUpgradeLevels);
        const serverMpsLevels = sanitizeLevelMap(sData.mpsUpgradeLevels);
        const serverEquippedCoin =
          typeof sData.equippedCoinId === 'string' && serverOwnedCoins.includes(sData.equippedCoinId)
            ? sData.equippedCoinId
            : 'bronze_starter';
        const serverClaimedAchs = Array.isArray(sData.claimedAchievementIds)
          ? Array.from(
              new Set(
                sData.claimedAchievementIds.map(String).filter((id) => id.length > 0 && id.length <= 60)
              )
            ).slice(0, 50)
          : [];
        const serverLoginStreak = Math.max(0, Math.min(36500, Math.floor(Number(sData.loginStreak || 0))));
        const serverLastDailyDate =
          typeof sData.lastDailyClaimDate === 'string' &&
          /^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(sData.lastDailyClaimDate)
            ? sData.lastDailyClaimDate
            : '';
        const serverLastSavedAtMs = Math.max(
          1600000000000,
          Math.floor(Number(sData.lastSavedAtMs || serverTimeMs))
        );

        const clientNextBalance = Math.max(0, Number(rawNext.balance || 0));
        const clientNextRun = Math.max(0, Number(rawNext.runEarnings || 0));
        const clientNextLifetime = Math.max(clientNextRun, Number(rawNext.lifetimeEarnings || 0));
        const clientNextMaxLifetime = Math.max(
          clientNextLifetime,
          clientNextBalance,
          Number(rawNext.maxLifetimeEarnings || 0)
        );
        const clientNextClicks = Math.max(0, Math.min(999999999999, Math.floor(Number(rawNext.totalClicks || 0))));
        const clientNextRebirth = Math.max(0, Math.min(10000, Math.floor(Number(rawNext.rebirthCount || 0))));
        const clientClickLevels = sanitizeLevelMap(rawNext.clickUpgradeLevels);
        const clientMpsLevels = sanitizeLevelMap(rawNext.mpsUpgradeLevels);
        const clientRegularCoins = Array.isArray(rawNext.ownedCoinIds)
          ? rawNext.ownedCoinIds
              .map(String)
              .filter(
                (id) =>
                  VALID_COIN_IDS.has(id) &&
                  !PREMIUM_COIN_ID_SET.has(id) &&
                  !EVENT_COIN_IDS.has(id) &&
                  isReleasedCoinId(id)
              )
          : ['bronze_starter'];
        const clientClaimedAchs = Array.isArray(rawNext.claimedAchievementIds)
          ? rawNext.claimedAchievementIds.map(String).filter((id) => id.length > 0 && id.length <= 60)
          : [];
        const clientLoginStreak = Math.max(0, Math.min(36500, Math.floor(Number(rawNext.loginStreak || 0))));
        const clientLastDailyDate =
          typeof rawNext.lastDailyClaimDate === 'string' &&
          /^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(rawNext.lastDailyClaimDate)
            ? rawNext.lastDailyClaimDate
            : '';

        if (clientNextLifetime + 0.01 < clientNextRun) {
          res.status(400).json({ ok: false, code: 'invalid_payload', reason: 'Lifetime earnings cannot be lower than run earnings.' });
          return;
        }
        if (clientNextBalance > clientNextLifetime + 1) {
          res.status(400).json({ ok: false, code: 'invalid_payload', reason: 'Balance cannot exceed lifetime earnings.' });
          return;
        }

        const activeTempBoostMult = getActiveTempBoostMultiplier(eventProgress, serverTimeMs);
        const serverSnapshotForDelta: SnapshotInput = {
          balance: serverBalance,
          lifetimeEarnings: serverLifetime,
          runEarnings: serverRun,
          totalClicks: serverClicks,
          clickUpgradeLevels: serverClickLevels,
          mpsUpgradeLevels: serverMpsLevels,
          ownedCoinIds: serverOwnedCoins,
          equippedCoinId: serverEquippedCoin,
          rebirthCount: serverRebirthCount,
          hasDoubleMoney: serverHasDoubleMoney,
          lastSavedAtMs: serverLastSavedAtMs,
        };
        const elapsedSeconds = Math.max(1, (serverTimeMs - serverLastSavedAtMs) / 1000);

        let finalBalance = clientNextBalance;
        let finalRun = clientNextRun;
        let finalLifetime = Math.max(monotonicLifetimeFloor, clientNextLifetime);
        let finalMaxLifetime = Math.max(serverMaxLifetime, clientNextMaxLifetime, finalLifetime);
        let finalClicks = Math.max(serverClicks, clientNextClicks);
        const finalRebirthCount = serverRebirthCount; // Rebirth transitions happen only on /api/rebirth
        let finalClickLevels = clientClickLevels;
        let finalMpsLevels = clientMpsLevels;
        let finalOwnedCoins = Array.from(
          new Set(['bronze_starter', ...serverOwnedCoins, ...clientRegularCoins, ...protectedServerCoins])
        )
          .filter(isReleasedCoinId)
          .slice(0, 30);
        let finalEquippedCoin =
          typeof rawNext.equippedCoinId === 'string' && finalOwnedCoins.includes(rawNext.equippedCoinId)
            ? rawNext.equippedCoinId
            : serverEquippedCoin;
        if (!finalOwnedCoins.includes(finalEquippedCoin)) {
          finalEquippedCoin = finalOwnedCoins[0] || 'bronze_starter';
        }
        const finalClaimedAchs = Array.from(
          new Set([...serverClaimedAchs, ...clientClaimedAchs])
        ).slice(0, 50);
        const finalLoginStreak = Math.max(serverLoginStreak, clientLoginStreak);
        const finalLastDailyDate =
          clientLastDailyDate > serverLastDailyDate ? clientLastDailyDate : serverLastDailyDate;
        let mergedFromServer = false;

        if (serverRebirthCount > clientNextRebirth) {
          // Another tab/request already completed a newer Rebirth — never overwrite post-rebirth state!
          mergedFromServer = true;
          finalBalance = serverBalance;
          finalRun = serverRun;
          finalClickLevels = serverClickLevels;
          finalMpsLevels = serverMpsLevels;
          finalOwnedCoins = Array.from(new Set(['bronze_starter', ...serverOwnedCoins, ...protectedServerCoins]))
            .filter(isReleasedCoinId)
            .slice(0, 30);
          finalEquippedCoin = finalOwnedCoins.includes(serverEquippedCoin) ? serverEquippedCoin : 'bronze_starter';
          finalLifetime = Math.max(monotonicLifetimeFloor, finalRun, clientNextLifetime);
          finalMaxLifetime = Math.max(serverMaxLifetime, finalLifetime, clientNextMaxLifetime);
          finalClicks = Math.max(serverClicks, clientNextClicks);
        } else if (
          rawBase &&
          serverLastSavedAtMs > Math.floor(Number(rawBase.lastSavedAtMs || 0)) + 1000
        ) {
          // Concurrent write from another tab/device occurred since this tab's last baseline
          mergedFromServer = true;
          const baseLifetime = Math.max(0, Number(rawBase.lifetimeEarnings || 0));
          const baseClicks = Math.max(0, Math.floor(Number(rawBase.totalClicks || 0)));
          const baseClickMap = sanitizeLevelMap(rawBase.clickUpgradeLevels);
          const baseMpsMap = sanitizeLevelMap(rawBase.mpsUpgradeLevels);
          const baseCoins = Array.isArray(rawBase.ownedCoinIds) ? rawBase.ownedCoinIds.map(String) : [];

          const clientBoughtCoins = clientRegularCoins.some(
            (id) => !baseCoins.includes(id) && !serverOwnedCoins.includes(id)
          );
          const clientUpgraded =
            Object.entries(clientClickLevels).some(([k, v]) => v > (baseClickMap[k] || 0)) ||
            Object.entries(clientMpsLevels).some(([k, v]) => v > (baseMpsMap[k] || 0));

          const earnedDelta = Math.max(0, clientNextLifetime - baseLifetime);
          const clicksDelta = Math.max(0, clientNextClicks - baseClicks);

          // Preserve server's purchases/coins/upgrades so two tabs cannot corrupt balance or double-spend
          finalClickLevels = serverClickLevels;
          finalMpsLevels = serverMpsLevels;
          finalOwnedCoins = Array.from(new Set(['bronze_starter', ...serverOwnedCoins, ...protectedServerCoins]))
            .filter(isReleasedCoinId)
            .slice(0, 30);
          finalEquippedCoin = finalOwnedCoins.includes(serverEquippedCoin) ? serverEquippedCoin : 'bronze_starter';

          if (!clientBoughtCoins && !clientUpgraded && earnedDelta > 0) {
            const maxDelta = computeMaxPlausibleEarningsDelta(
              serverSnapshotForDelta,
              {
                clickUpgradeLevels: serverClickLevels,
                mpsUpgradeLevels: serverMpsLevels,
                ownedCoinIds: finalOwnedCoins,
                equippedCoinId: finalEquippedCoin,
                rebirthCount: finalRebirthCount,
                hasDoubleMoney: serverHasDoubleMoney,
              },
              elapsedSeconds
            );
            const safeDelta = effectiveOwnerSession ? earnedDelta : Math.min(earnedDelta, maxDelta);
            finalBalance = roundMoney4(serverBalance + safeDelta);
            finalRun = roundMoney4(serverRun + safeDelta);
            finalLifetime = Math.max(monotonicLifetimeFloor, finalRun, roundMoney4(serverLifetime + safeDelta));
            finalClicks = serverClicks + clicksDelta;
          } else {
            finalBalance = serverBalance;
            finalRun = serverRun;
            finalLifetime = Math.max(monotonicLifetimeFloor, finalRun, clientNextLifetime);
            finalClicks = Math.max(serverClicks, clientNextClicks);
          }
          finalMaxLifetime = Math.max(serverMaxLifetime, finalLifetime, finalBalance, clientNextMaxLifetime);
        } else {
          // Standard authoritative path
          finalLifetime = Math.max(monotonicLifetimeFloor, clientNextLifetime);
          finalRun = Math.min(finalLifetime, Math.max(0, finalRun));
          finalBalance = Math.min(finalLifetime + 1, Math.max(0, finalBalance));
          finalMaxLifetime = Math.max(serverMaxLifetime, finalLifetime, finalBalance, clientNextMaxLifetime);

          const maxAllowedDelta = computeMaxPlausibleEarningsDelta(
            serverSnapshotForDelta,
            {
              clickUpgradeLevels: finalClickLevels,
              mpsUpgradeLevels: finalMpsLevels,
              ownedCoinIds: finalOwnedCoins,
              equippedCoinId: finalEquippedCoin,
              rebirthCount: finalRebirthCount,
              hasDoubleMoney: serverHasDoubleMoney,
            },
            elapsedSeconds
          );
          const delta = Math.max(0, finalLifetime - monotonicLifetimeFloor);
          if (delta > maxAllowedDelta && !effectiveOwnerSession) {
            console.warn('[save-progress-rate-exceeded]', uid, {
              delta,
              maxAllowedDelta,
              elapsedSeconds,
            });
            res.status(400).json({
              ok: false,
              code: 'rate_exceeded',
              reason: 'Earnings increased faster than permitted by game rules.',
            });
            return;
          }
        }

        // Strict invariant: lifetimeEarnings must ALWAYS be >= runEarnings (firestore.rules:222)
        finalRun = Math.min(finalLifetime, Math.max(0, finalRun));

        const finalMps = getEffectiveMps(
          {
            mpsUpgradeLevels: finalMpsLevels,
            equippedCoinId: finalEquippedCoin,
            rebirthCount: finalRebirthCount,
            hasDoubleMoney: serverHasDoubleMoney,
          },
          cfg.eventActive ? cfg.eventMultiplier : 1,
          activeTempBoostMult
        );

        // Build diff-only update for players/{uid} against EXACT raw Firestore fields so
        // matchesPlayerSnapshot and isValidPlayerData (required keys) never drift!
        const changedPlayerData: Record<string, unknown> = {};
        if (sData.username === undefined || finalUsername !== sData.username) {
          changedPlayerData.username = finalUsername;
        }
        if (sData.isVerifiedOwner === undefined || finalIsVerifiedOwner !== (sData.isVerifiedOwner === true)) {
          changedPlayerData.isVerifiedOwner = finalIsVerifiedOwner;
        }
        if (sData.balance === undefined || finalBalance !== rawServerBalance) {
          changedPlayerData.balance = finalBalance;
        }
        if (sData.lifetimeEarnings === undefined || finalLifetime !== rawServerLifetime) {
          changedPlayerData.lifetimeEarnings = finalLifetime;
        }
        if (sData.maxLifetimeEarnings === undefined || finalMaxLifetime !== rawServerMaxLifetime) {
          changedPlayerData.maxLifetimeEarnings = finalMaxLifetime;
        }
        if (
          sData.moneyPerSecond === undefined ||
          typeof sData.moneyPerSecond !== 'number' ||
          finalMps !== sData.moneyPerSecond
        ) {
          changedPlayerData.moneyPerSecond = finalMps;
        }
        if (sData.runEarnings === undefined || finalRun !== rawServerRun) {
          changedPlayerData.runEarnings = finalRun;
        }
        if (sData.totalClicks === undefined || finalClicks !== sData.totalClicks) {
          changedPlayerData.totalClicks = finalClicks;
        }
        if (
          sData.clickUpgradeLevels === undefined ||
          !mapsEqual(finalClickLevels, sanitizeLevelMap(sData.clickUpgradeLevels))
        ) {
          changedPlayerData.clickUpgradeLevels = finalClickLevels;
        }
        if (
          sData.mpsUpgradeLevels === undefined ||
          !mapsEqual(finalMpsLevels, sanitizeLevelMap(sData.mpsUpgradeLevels))
        ) {
          changedPlayerData.mpsUpgradeLevels = finalMpsLevels;
        }
        if (!Array.isArray(sData.ownedCoinIds) || !arraysEqual(finalOwnedCoins, rawServerOwnedList)) {
          changedPlayerData.ownedCoinIds = finalOwnedCoins;
        }
        if (sData.equippedCoinId === undefined || finalEquippedCoin !== sData.equippedCoinId) {
          changedPlayerData.equippedCoinId = finalEquippedCoin;
        }
        if (
          !Array.isArray(sData.claimedAchievementIds) ||
          !arraysEqual(finalClaimedAchs, sData.claimedAchievementIds.map(String))
        ) {
          changedPlayerData.claimedAchievementIds = finalClaimedAchs;
        }
        if (sData.rebirthCount === undefined || finalRebirthCount !== sData.rebirthCount) {
          changedPlayerData.rebirthCount = finalRebirthCount;
        }
        if (sData.loginStreak === undefined || finalLoginStreak !== sData.loginStreak) {
          changedPlayerData.loginStreak = finalLoginStreak;
        }
        if (sData.lastDailyClaimDate === undefined || finalLastDailyDate !== sData.lastDailyClaimDate) {
          changedPlayerData.lastDailyClaimDate = finalLastDailyDate;
        }

        const desiredLb: Record<string, unknown> = {
          username: finalUsername,
          lifetimeEarnings: finalLifetime,
          maxLifetimeEarnings: finalMaxLifetime,
          moneyPerSecond: finalMps,
          rebirthCount: finalRebirthCount,
          equippedCoinId: finalEquippedCoin,
          coinsOwned: Math.max(1, finalOwnedCoins.length),
          isVerifiedOwner: finalIsVerifiedOwner,
        };

        const changedLbData: Record<string, unknown> = {};
        let needLbWrite = false;
        if (!lbRes.exists || !lData || !lbRes.updateTime) {
          needLbWrite = true;
        } else {
          if (lData.username !== finalUsername) changedLbData.username = finalUsername;
          if (lData.lifetimeEarnings !== finalLifetime) {
            changedLbData.lifetimeEarnings = finalLifetime;
          }
          if (lData.maxLifetimeEarnings !== finalMaxLifetime) {
            changedLbData.maxLifetimeEarnings = finalMaxLifetime;
          }
          if (lData.moneyPerSecond !== finalMps) {
            changedLbData.moneyPerSecond = finalMps;
          }
          if (lData.rebirthCount !== finalRebirthCount) {
            changedLbData.rebirthCount = finalRebirthCount;
          }
          if (lData.equippedCoinId !== finalEquippedCoin) {
            changedLbData.equippedCoinId = finalEquippedCoin;
          }
          if (lData.coinsOwned !== Math.max(1, finalOwnedCoins.length)) {
            changedLbData.coinsOwned = Math.max(1, finalOwnedCoins.length);
          }
          if ((lData.isVerifiedOwner === true) !== finalIsVerifiedOwner) {
            changedLbData.isVerifiedOwner = finalIsVerifiedOwner;
          }
          needLbWrite = Object.keys(changedLbData).length > 0;
        }

        const playerDirtyKeys = Object.keys(changedPlayerData);
        const hasChanges = playerDirtyKeys.length > 0 || needLbWrite;

        if (hasChanges) {
          changedPlayerData.lastSavedAtMs = serverTimeMs;
          const playerFieldPaths = Object.keys(changedPlayerData);
          const writes: FsCommitWrite[] = [
            {
              update: {
                name: getFirestoreDocName(`players/${uid}`),
                fields: toFsFields(changedPlayerData),
              },
              updateMask: { fieldPaths: playerFieldPaths },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { updateTime: playerRes.updateTime },
            },
          ];

          if (needLbWrite) {
            if (lbRes.exists && lbRes.updateTime) {
              writes.push({
                update: {
                  name: getFirestoreDocName(`leaderboard/${uid}`),
                  fields: toFsFields(changedLbData),
                },
                updateMask: { fieldPaths: Object.keys(changedLbData) },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: { updateTime: lbRes.updateTime },
              });
            } else {
              writes.push({
                update: {
                  name: getFirestoreDocName(`leaderboard/${uid}`),
                  fields: toFsFields({ userId: uid, ...desiredLb }),
                },
                updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
                currentDocument: { exists: false },
              });
            }
          }

          const commitRes = await fsCommitWrites(writes, bearerToken);
          if (!commitRes.ok) {
            if (commitRes.status === 409 && attempt < 2) {
              console.warn('[save-progress-cas-retry]', uid, 'attempt', attempt + 1);
              continue;
            }
            console.error(
              '[save-progress-commit-error]',
              commitRes.status,
              uid,
              commitRes.errorText?.slice(0, 320)
            );
            if (commitRes.status === 401) {
              res.status(401).json({
                ok: false,
                code: 'unauthenticated',
                firebaseCode: 'UNAUTHENTICATED',
                reason: 'Session expired. Refreshing authentication...',
              });
              return;
            }
            if (commitRes.status === 409) {
              res.status(409).json({
                ok: false,
                code: 'conflict',
                firebaseCode: 'ABORTED',
                reason: 'Your account was updated simultaneously. Retrying with latest state.',
              });
              return;
            }
            if (commitRes.status === 403) {
              res.status(403).json({
                ok: false,
                code: 'permission_denied',
                firebaseCode: 'PERMISSION_DENIED',
                reason: 'Could not save progress due to account permissions. Please refresh or sign back in.',
              });
              return;
            }
            res.status(500).json({
              ok: false,
              code: 'commit_failed',
              reason: 'Cloud save failed temporarily. Your progress is queued to retry.',
            });
            return;
          }
        }

        const savedSnapshot = {
          ownerId: uid,
          username: finalUsername,
          balance: finalBalance,
          lifetimeEarnings: finalLifetime,
          maxLifetimeEarnings: finalMaxLifetime,
          runEarnings: finalRun,
          totalClicks: finalClicks,
          clickUpgradeLevels: finalClickLevels,
          mpsUpgradeLevels: finalMpsLevels,
          ownedCoinIds: finalOwnedCoins,
          equippedCoinId: finalEquippedCoin,
          claimedAchievementIds: finalClaimedAchs,
          rebirthCount: finalRebirthCount,
          loginStreak: finalLoginStreak,
          lastDailyClaimDate: finalLastDailyDate,
          isVerifiedOwner: finalIsVerifiedOwner,
          hasDoubleMoney: serverHasDoubleMoney,
          premiumPurchases: serverPremiumPurchases,
          lastSavedAtMs: hasChanges ? serverTimeMs : serverLastSavedAtMs,
          createdAtMs:
            typeof sData.createdAt === 'number' && Number.isFinite(sData.createdAt)
              ? sData.createdAt
              : serverTimeMs,
        };

        const responsePayload = {
          ok: true,
          noop: !hasChanges,
          mergedFromServer,
          saved: savedSnapshot,
          moneyPerSecond: finalMps,
          serverTimeMs,
        };

        if (cacheKey) {
          if (recentSaveTxCache.size > 4000) {
            for (const [k, v] of recentSaveTxCache.entries()) {
              if (v.expiresAtMs <= nowMs) recentSaveTxCache.delete(k);
            }
          }
          recentSaveTxCache.set(cacheKey, {
            expiresAtMs: nowMs + 120_000,
            payload: responsePayload,
          });
        }

        res.json(responsePayload);
        return;
      }
    } finally {
      saveInFlightUids.delete(uid);
    }
  });

  // ==========================================================================
  // New Year's Fireworks Festival API Routes
  // ==========================================================================

  app.get('/api/event/status', async (_req, res) => {
    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    const isLive = isNewYearEventLive(config, serverTimeMs);
    const part2State = getPart2ServerState(serverTimeMs);
    res.json({
      ok: true,
      config,
      isLive,
      eventEnded: !isLive,
      serverTimeMs,
      part2Released: part2State.part2Released,
      part2ReleaseIso: part2State.part2ReleaseIso,
      part2ReleaseMs: part2State.part2ReleaseMs,
      part2Timezone: part2State.part2Timezone,
      part2CountdownMs: part2State.part2CountdownMs,
      maxRebirthLevel: part2State.maxRebirthLevel,
      wheelCost: NEW_YEAR_WHEEL_COST,
      wheelTotalWeight: WHEEL_TOTAL_WEIGHT,
      wheelRewards: part2State.wheelRewards,
      part2WheelRewards: part2State.part2WheelRewards,
      clickCycleTarget: CLICKS_PER_FIREWORKS_REWARD,
      fireworksPerCycle: FIREWORKS_PER_CLICK_CYCLE,
    });
  });

  app.post('/api/event/clicks/record', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, accepted: false, reason: 'Please sign in to earn Fireworks.' });
      return;
    }

    const body = req.body as { clicksDelta?: unknown; batchId?: unknown } | undefined;
    const rawDelta = Math.floor(Number(body?.clicksDelta));
    const batchId = typeof body?.batchId === 'string' ? body.batchId.trim() : '';

    if (!Number.isFinite(rawDelta) || rawDelta < 1 || rawDelta > 120) {
      res.status(400).json({ ok: false, accepted: false, reason: 'Invalid click batch size.' });
      return;
    }
    if (!SAFE_TX_ID_REGEX.test(batchId)) {
      res.status(400).json({ ok: false, accepted: false, reason: 'Invalid click batch identifier.' });
      return;
    }

    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    if (!isNewYearEventLive(config, serverTimeMs)) {
      res.status(403).json({
        ok: false,
        accepted: false,
        eventEnded: true,
        reason: "The New Year's Fireworks Festival has ended.",
        serverTimeMs,
      });
      return;
    }

    // Soft sliding-window velocity check (max ~35 clicks/sec, flags extreme bursts without banning legitimate players)
    const rate = clickRateTracker.get(tokenUser.uid);
    let acceptedDelta = rawDelta;
    let flaggedSuspicious = false;
    if (!rate || serverTimeMs - rate.windowStartMs > 2000) {
      clickRateTracker.set(tokenUser.uid, { windowStartMs: serverTimeMs, countInWindow: rawDelta });
    } else {
      const nextWindowCount = rate.countInWindow + rawDelta;
      if (nextWindowCount > 80) {
        acceptedDelta = Math.max(0, 80 - rate.countInWindow);
        flaggedSuspicious = true;
      }
      rate.countInWindow = Math.min(80, nextWindowCount);
    }

    // Idempotency check
    const existingTx = await fsGetDoc(`eventTransactions/${batchId}`, bearerToken);
    if (existingTx.exists) {
      const currentEvent = await fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken);
      const progress = parseEventProgressDoc(tokenUser.uid, `Player_${tokenUser.uid.slice(0, 6)}`, currentEvent.data);
      res.json({
        ok: true,
        accepted: true,
        alreadyProcessed: true,
        awardedFireworks: 0,
        awardedCycles: 0,
        eventProgress: progress,
        serverTimeMs,
      });
      return;
    }

    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken),
    ]);

    if (!playerRes.exists || !playerRes.data) {
      res.status(404).json({ ok: false, accepted: false, reason: 'Player profile not initialized yet.' });
      return;
    }

    const username =
      typeof playerRes.data.username === 'string' && playerRes.data.username.length >= 3
        ? playerRes.data.username
        : `Player_${tokenUser.uid.slice(0, 6)}`;

    if (flaggedSuspicious && acceptedDelta === 0) {
      // Log suspicious rate spike without banning or blocking future legitimate play
      const flagId = `flag_${crypto.randomBytes(8).toString('hex')}`;
      await fsCommitWrites(
        [
          buildEventTxFsWrite({
            id: flagId,
            userId: tokenUser.uid,
            username,
            txType: 'suspicious_flag',
            rewardId: 'click_rate_exceeded',
            label: `High click velocity burst (${rawDelta} clicks in <2s)`,
            fireworksDelta: 0,
            moneyDelta: 0,
            coinId: '',
            serverTimeMs,
          }),
        ],
        bearerToken
      ).catch(() => null);
      const progress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
      res.status(429).json({
        ok: false,
        accepted: false,
        reason: 'Clicking too fast — please wait a moment and continue.',
        eventProgress: progress,
        serverTimeMs,
      });
      return;
    }

    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const nextClicks = currentProgress.validatedEventClicks + acceptedDelta;
    const prevCycles = currentProgress.rewardedClickCycles;
    const nextCycles = Math.floor(nextClicks / CLICKS_PER_FIREWORKS_REWARD);
    const awardedCycles = Math.max(0, nextCycles - prevCycles);
    const awardedFireworks = awardedCycles * FIREWORKS_PER_CLICK_CYCLE;

    const updatedProgress: PlayerEventProgress = {
      ...currentProgress,
      username,
      validatedEventClicks: nextClicks,
      rewardedClickCycles: Math.max(prevCycles, nextCycles),
      fireworksBalance: currentProgress.fireworksBalance + awardedFireworks,
      totalFireworksEarned: currentProgress.totalFireworksEarned + awardedFireworks,
      lastClickRecordedAtMs: serverTimeMs,
      updatedAtMs: serverTimeMs,
    };

    const writes: FsCommitWrite[] = [
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: eventRes.exists && eventRes.updateTime
          ? { updateTime: eventRes.updateTime }
          : { exists: false },
      },
      buildEventTxFsWrite({
        id: batchId,
        userId: tokenUser.uid,
        username,
        txType: awardedFireworks > 0 ? 'click_reward' : 'suspicious_flag',
        rewardId: awardedFireworks > 0 ? 'clicks_250_reward' : flaggedSuspicious ? 'click_rate_capped' : 'click_batch',
        label:
          awardedFireworks > 0
            ? `${awardedCycles * CLICKS_PER_FIREWORKS_REWARD} clicks milestone (+${awardedFireworks} Fireworks)`
            : flaggedSuspicious
              ? `Click batch capped from ${rawDelta} to ${acceptedDelta}`
              : `Validated ${acceptedDelta} event clicks`,
        fireworksDelta: awardedFireworks,
        moneyDelta: 0,
        coinId: '',
        serverTimeMs,
      }),
    ];

    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, accepted: false, reason: 'Concurrent update — retrying shortly.' });
        return;
      }
      console.error('[event-clicks-commit-error]', commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, accepted: false, reason: 'Could not save event clicks right now.' });
      return;
    }

    res.json({
      ok: true,
      accepted: true,
      acceptedClicks: acceptedDelta,
      awardedCycles,
      awardedFireworks,
      eventProgress: updatedProgress,
      serverTimeMs,
    });
  });

  app.post('/api/event/wheel/spin', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Please sign in to spin the New Year’s Wheel.' });
      return;
    }

    const body = req.body as { spinId?: unknown } | undefined;
    const spinId = typeof body?.spinId === 'string' ? body.spinId.trim() : '';
    if (!SAFE_TX_ID_REGEX.test(spinId)) {
      res.status(400).json({ ok: false, reason: 'Invalid wheel spin request ID.' });
      return;
    }

    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    if (!isNewYearEventLive(config, serverTimeMs)) {
      res.status(403).json({
        ok: false,
        eventEnded: true,
        reason: "The New Year's Fireworks Festival has ended. Wheel spins are closed.",
        serverTimeMs,
      });
      return;
    }

    // Check duplicate replay first
    const existingSpinTx = await fsGetDoc(`eventTransactions/${spinId}`, bearerToken);
    if (existingSpinTx.exists) {
      res.status(409).json({ ok: false, reason: 'This spin has already been processed.' });
      return;
    }

    // Per-UID short cooldown to prevent spam-clicking races
    const lastSpinReq = spinCooldownMap.get(tokenUser.uid) || 0;
    if (serverTimeMs - lastSpinReq < 1200) {
      res.status(429).json({ ok: false, reason: 'Please wait a second before spinning again.' });
      return;
    }
    spinCooldownMap.set(tokenUser.uid, serverTimeMs);

    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken),
    ]);

    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: 'Player save not found.' });
      return;
    }

    const playerData = playerRes.data;
    const currentBalance = Math.max(0, Number(playerData.balance || 0));
    if (currentBalance < NEW_YEAR_WHEEL_COST) {
      res.status(400).json({
        ok: false,
        reason: 'You need at least $1,000,000,000 to spin the New Year’s Wheel.',
        balance: currentBalance,
      });
      return;
    }

    const username =
      typeof playerData.username === 'string' && playerData.username.length >= 3
        ? playerData.username
        : `Player_${tokenUser.uid.slice(0, 6)}`;

    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const currentOwnedCoins = Array.isArray(playerData.ownedCoinIds)
      ? Array.from(new Set(playerData.ownedCoinIds.map(String)))
      : ['bronze_starter'];

    // Cryptographically fair server-side weighted draw across exact 1000 slots
    const part2Released = isNewYearPart2Released(serverTimeMs);
    const activeWheelRewards = getActiveWheelRewards(serverTimeMs);
    const roll = crypto.randomInt(0, WHEEL_TOTAL_WEIGHT);
    const reward = selectWheelRewardFromRoll(roll, activeWheelRewards);
    const rewardIndex = activeWheelRewards.findIndex((r) => r.id === reward.id);

    const currentRun = Math.max(0, Number(playerData.runEarnings || 0));
    const currentLifetime = Math.max(currentRun, Number(playerData.lifetimeEarnings || 0));
    const currentMaxLifetime = Math.max(
      currentLifetime,
      currentBalance,
      Number(playerData.maxLifetimeEarnings || 0)
    );

    let nextBalance = Math.round((currentBalance - NEW_YEAR_WHEEL_COST) * 10000) / 10000;
    let nextRunEarnings = currentRun;
    let nextLifetimeEarnings = currentLifetime;
    let nextMaxLifetimeEarnings = currentMaxLifetime;
    let moneyDelta = -NEW_YEAR_WHEEL_COST;
    let fireworksDelta = 0;
    let coinAwarded = '';
    let alreadyOwned = false;
    const nextOwnedCoins = [...currentOwnedCoins];
    const nextOwnedEventCoins = [...currentProgress.ownedEventCoinIds];

    let nextBoostMult = currentProgress.activeBoostMultiplier;
    let nextBoostStartedAtMs = currentProgress.activeBoostStartedAtMs;
    let nextBoostExpiresAtMs = currentProgress.activeBoostExpiresAtMs;

    if (reward.kind === 'money' && reward.moneyAmount) {
      nextBalance = Math.round((nextBalance + reward.moneyAmount) * 10000) / 10000;
      nextRunEarnings = Math.round((nextRunEarnings + reward.moneyAmount) * 10000) / 10000;
      nextLifetimeEarnings = Math.max(
        nextRunEarnings,
        Math.round((nextLifetimeEarnings + reward.moneyAmount) * 10000) / 10000
      );
      nextMaxLifetimeEarnings = Math.max(
        nextMaxLifetimeEarnings,
        nextLifetimeEarnings,
        nextBalance
      );
      moneyDelta += reward.moneyAmount;
    } else if (reward.kind === 'fireworks' && reward.fireworksAmount) {
      fireworksDelta = reward.fireworksAmount;
    } else if (reward.kind === 'coin' && reward.coinId) {
      coinAwarded = reward.coinId;
      alreadyOwned =
        nextOwnedCoins.includes(reward.coinId) || nextOwnedEventCoins.includes(reward.coinId);
      if (!alreadyOwned) {
        if (nextOwnedCoins.length < 30) nextOwnedCoins.push(reward.coinId);
        nextOwnedEventCoins.push(reward.coinId);
      }
    } else if (reward.kind === 'boost' && reward.boostMultiplier && reward.boostDurationMs) {
      const nextBoost = computeNextTempBoostState(
        currentProgress,
        reward.boostMultiplier,
        reward.boostDurationMs,
        serverTimeMs
      );
      nextBoostMult = nextBoost.activeBoostMultiplier;
      nextBoostStartedAtMs = nextBoost.activeBoostStartedAtMs;
      nextBoostExpiresAtMs = nextBoost.activeBoostExpiresAtMs;
    }

    const nextRewardCounts = { ...currentProgress.wheelRewardCounts };
    nextRewardCounts[reward.id] = (nextRewardCounts[reward.id] || 0) + 1;

    const updatedProgress: PlayerEventProgress = {
      ...currentProgress,
      username,
      fireworksBalance: currentProgress.fireworksBalance + fireworksDelta,
      totalFireworksEarned: currentProgress.totalFireworksEarned + fireworksDelta,
      ownedEventCoinIds: Array.from(new Set(nextOwnedEventCoins)),
      wheelSpinsCount: currentProgress.wheelSpinsCount + 1,
      wheelRewardCounts: nextRewardCounts,
      activeBoostMultiplier: nextBoostMult,
      activeBoostStartedAtMs: nextBoostStartedAtMs,
      activeBoostExpiresAtMs: nextBoostExpiresAtMs,
      lastSpinAtMs: serverTimeMs,
      updatedAtMs: serverTimeMs,
    };

    const playerUpdateFields: Record<string, unknown> = {
      balance: nextBalance,
      ownedCoinIds: nextOwnedCoins,
    };
    const playerUpdateMask = ['balance', 'ownedCoinIds'];
    if (nextRunEarnings !== currentRun) {
      playerUpdateFields.runEarnings = nextRunEarnings;
      playerUpdateMask.push('runEarnings');
    }
    if (nextLifetimeEarnings !== currentLifetime) {
      playerUpdateFields.lifetimeEarnings = nextLifetimeEarnings;
      playerUpdateMask.push('lifetimeEarnings');
    }
    if (nextMaxLifetimeEarnings !== currentMaxLifetime) {
      playerUpdateFields.maxLifetimeEarnings = nextMaxLifetimeEarnings;
      playerUpdateMask.push('maxLifetimeEarnings');
    }

    const writes: FsCommitWrite[] = [
      {
        update: {
          name: getFirestoreDocName(`players/${tokenUser.uid}`),
          fields: toFsFields(playerUpdateFields),
        },
        updateMask: { fieldPaths: playerUpdateMask },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: playerRes.updateTime },
      },
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument:
          eventRes.exists && eventRes.updateTime
            ? { updateTime: eventRes.updateTime }
            : { exists: false },
      },
      buildEventTxFsWrite({
        id: spinId,
        userId: tokenUser.uid,
        username,
        txType: 'wheel_spin',
        rewardId: reward.id,
        label: alreadyOwned ? `${reward.label} (already owned)` : reward.label,
        fireworksDelta,
        moneyDelta,
        coinId: coinAwarded,
        alreadyOwned,
        serverTimeMs,
      }),
    ];

    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, reason: 'Balance changed during spin. Please try again — no money was deducted.' });
        return;
      }
      console.error('[event-wheel-commit-error]', commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: 'Spin could not be completed. No money was deducted.' });
      return;
    }

    res.json({
      ok: true,
      spinId,
      part2Released,
      rewardIndex,
      reward,
      alreadyOwned,
      balance: nextBalance,
      runEarnings: nextRunEarnings,
      lifetimeEarnings: nextLifetimeEarnings,
      maxLifetimeEarnings: nextMaxLifetimeEarnings,
      ownedCoinIds: nextOwnedCoins,
      eventProgress: updatedProgress,
      serverTimeMs,
    });
  });

  app.post('/api/event/shop/buy', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Please sign in to buy event coins.' });
      return;
    }

    const body = req.body as { coinId?: unknown; purchaseId?: unknown } | undefined;
    const coinId = typeof body?.coinId === 'string' ? body.coinId.trim() : '';
    const purchaseId = typeof body?.purchaseId === 'string' ? body.purchaseId.trim() : '';

    const coin = EVENT_SHOP_COIN_MAP.get(coinId);
    if (!coin || !coin.fireworksPrice || coin.fireworksPrice <= 0) {
      res.status(400).json({ ok: false, reason: 'This coin is not available in the Fireworks Shop.' });
      return;
    }
    if (!SAFE_TX_ID_REGEX.test(purchaseId)) {
      res.status(400).json({ ok: false, reason: 'Invalid purchase request ID.' });
      return;
    }

    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    if (!isNewYearEventLive(config, serverTimeMs)) {
      res.status(403).json({
        ok: false,
        eventEnded: true,
        reason: "The New Year's Fireworks Festival has ended. Event shop purchases are closed.",
        serverTimeMs,
      });
      return;
    }

    const existingTx = await fsGetDoc(`eventTransactions/${purchaseId}`, bearerToken);
    if (existingTx.exists) {
      res.status(409).json({ ok: false, reason: 'This purchase was already processed.' });
      return;
    }

    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken),
    ]);

    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: 'Player save not found.' });
      return;
    }

    const playerData = playerRes.data;
    const username =
      typeof playerData.username === 'string' && playerData.username.length >= 3
        ? playerData.username
        : `Player_${tokenUser.uid.slice(0, 6)}`;
    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const currentOwnedCoins = Array.isArray(playerData.ownedCoinIds)
      ? Array.from(new Set(playerData.ownedCoinIds.map(String)))
      : ['bronze_starter'];

    if (currentOwnedCoins.includes(coinId) || currentProgress.ownedEventCoinIds.includes(coinId)) {
      res.status(409).json({ ok: false, reason: `You already own ${coin.name}.` });
      return;
    }

    if (currentProgress.fireworksBalance < coin.fireworksPrice) {
      res.status(400).json({
        ok: false,
        reason: `You need ${coin.fireworksPrice.toLocaleString()} Fireworks to buy ${coin.name}.`,
        fireworksBalance: currentProgress.fireworksBalance,
      });
      return;
    }

    const nextOwnedCoins = currentOwnedCoins.length < 30 ? [...currentOwnedCoins, coinId] : currentOwnedCoins;
    const nextOwnedEventCoins = Array.from(new Set([...currentProgress.ownedEventCoinIds, coinId]));
    const updatedProgress: PlayerEventProgress = {
      ...currentProgress,
      username,
      fireworksBalance: currentProgress.fireworksBalance - coin.fireworksPrice,
      totalFireworksSpent: currentProgress.totalFireworksSpent + coin.fireworksPrice,
      ownedEventCoinIds: nextOwnedEventCoins,
      updatedAtMs: serverTimeMs,
    };

    const writes: FsCommitWrite[] = [
      {
        update: {
          name: getFirestoreDocName(`players/${tokenUser.uid}`),
          fields: toFsFields({
            ownedCoinIds: nextOwnedCoins,
          }),
        },
        updateMask: { fieldPaths: ['ownedCoinIds'] },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { updateTime: playerRes.updateTime },
      },
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument:
          eventRes.exists && eventRes.updateTime
            ? { updateTime: eventRes.updateTime }
            : { exists: false },
      },
      buildEventTxFsWrite({
        id: purchaseId,
        userId: tokenUser.uid,
        username,
        txType: 'shop_purchase',
        rewardId: coinId,
        label: `Purchased ${coin.name} (${coin.fireworksPrice.toLocaleString()} FW)`,
        fireworksDelta: -coin.fireworksPrice,
        moneyDelta: 0,
        coinId,
        serverTimeMs,
      }),
    ];

    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, reason: 'Account updated concurrently. Please retry.' });
        return;
      }
      console.error('[event-shop-commit-error]', commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: 'Purchase failed. No Fireworks were spent.' });
      return;
    }

    res.json({
      ok: true,
      coinId,
      fireworksBalance: updatedProgress.fireworksBalance,
      ownedCoinIds: nextOwnedCoins,
      eventProgress: updatedProgress,
      serverTimeMs,
    });
  });

  app.post('/api/event/config', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Authentication required.' });
      return;
    }
    if (!(await isAuthorizedOwner(tokenUser))) {
      res.status(403).json({ ok: false, reason: 'Only the verified owner may update event settings.' });
      return;
    }

    const body = req.body as {
      enabled?: unknown;
      title?: unknown;
      deadlineIso?: unknown;
      timezone?: unknown;
      currencyExpirationPolicy?: unknown;
    } | undefined;

    if (typeof body?.enabled !== 'boolean') {
      res.status(400).json({ ok: false, reason: 'Enabled flag must be boolean.' });
      return;
    }
    const title =
      typeof body?.title === 'string' && body.title.trim().length > 0
        ? body.title.trim().slice(0, 80)
        : DEFAULT_NEW_YEAR_EVENT_CONFIG.title;
    const deadlineIso = typeof body?.deadlineIso === 'string' ? body.deadlineIso.trim() : '';
    const deadlineMs = Date.parse(deadlineIso);
    if (!deadlineIso || !Number.isFinite(deadlineMs)) {
      res.status(400).json({ ok: false, reason: 'Valid ISO deadline date/time is required.' });
      return;
    }
    const timezone =
      typeof body?.timezone === 'string' && body.timezone.trim().length > 0
        ? body.timezone.trim().slice(0, 60)
        : DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone;
    const policy = body?.currencyExpirationPolicy;
    if (policy !== 'preserve' && policy !== 'freeze' && policy !== 'convert_disabled') {
      res.status(400).json({ ok: false, reason: 'Invalid currency expiration policy.' });
      return;
    }

    const logId = `evtcfg_${crypto.randomBytes(6).toString('hex')}`;
    const writes: FsCommitWrite[] = [
      {
        update: {
          name: getFirestoreDocName(`eventConfig/${NEW_YEAR_EVENT_ID}`),
          fields: toFsFields({
            eventId: NEW_YEAR_EVENT_ID,
            title,
            enabled: body.enabled,
            deadlineIso,
            timezone,
            currencyExpirationPolicy: policy,
            updatedByUid: tokenUser.uid,
            updatedByUsername: 'junior_owner',
          }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
      {
        update: {
          name: getFirestoreDocName(`adminLogs/${logId}`),
          fields: toFsFields({
            action: 'update_new_year_event',
            category: 'config',
            adminUid: tokenUser.uid,
            adminUsername: 'junior_owner',
            targetUserId: NEW_YEAR_EVENT_ID,
            targetUsername: 'Global Festival',
            summary: `${body.enabled ? 'Enabled' : 'Disabled'} New Year event (deadline: ${deadlineIso}, policy: ${policy})`,
          }),
        },
        updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        currentDocument: { exists: false },
      },
    ];

    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      console.error('[event-config-commit-error]', commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: 'Could not save event configuration.' });
      return;
    }

    eventConfigCache = null;
    const updatedConfig = await fetchActiveEventConfig(true);
    res.json({
      ok: true,
      config: updatedConfig,
      isLive: isNewYearEventLive(updatedConfig, Date.now()),
      serverTimeMs: Date.now(),
    });
  });

  app.get('/api/event/admin/stats', async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: 'Authentication required.' });
      return;
    }
    if (!(await isAuthorizedOwner(tokenUser))) {
      res.status(403).json({ ok: false, reason: 'Only the verified owner may view festival analytics.' });
      return;
    }

    const [playersRes, txRes] = await Promise.all([
      fsListCollection('newYearEvent', bearerToken, 500),
      fsListCollection('eventTransactions', bearerToken, 500),
    ]);

    const playerDocs = playersRes.ok ? playersRes.docs : [];
    const txDocs = txRes.ok ? txRes.docs : [];

    let totalFireworksEarned = 0;
    let totalFireworksSpent = 0;
    let totalWheelSpins = 0;
    let participatingPlayers = 0;
    const rewardCounts: Record<string, number> = {};

    for (const row of playerDocs) {
      const uname = String(row.data.username || '');
      if (uname.toLowerCase().startsWith('e2e_')) continue;
      participatingPlayers += 1;
      totalFireworksEarned += Math.max(0, Math.floor(Number(row.data.totalFireworksEarned || 0)));
      totalFireworksSpent += Math.max(0, Math.floor(Number(row.data.totalFireworksSpent || 0)));
      totalWheelSpins += Math.max(0, Math.floor(Number(row.data.wheelSpinsCount || 0)));
      const counts = row.data.wheelRewardCounts;
      if (counts && typeof counts === 'object' && !Array.isArray(counts)) {
        for (const [k, v] of Object.entries(counts as Record<string, unknown>)) {
          rewardCounts[k] = (rewardCounts[k] || 0) + Math.max(0, Math.floor(Number(v) || 0));
        }
      }
    }

    const allTx: EventTransactionRecord[] = txDocs
      .map((row) => ({
        id: String(row.data.id || row.id),
        userId: String(row.data.userId || ''),
        username: String(row.data.username || ''),
        txType: String(row.data.txType || 'click_reward') as EventTransactionRecord['txType'],
        rewardId: String(row.data.rewardId || ''),
        label: String(row.data.label || ''),
        fireworksDelta: Number(row.data.fireworksDelta || 0),
        moneyDelta: Number(row.data.moneyDelta || 0),
        coinId: String(row.data.coinId || ''),
        alreadyOwned: row.data.alreadyOwned === true,
        serverTimeMs: Number(row.data.serverTimeMs || 0),
      }))
      .filter((t) => !t.username.toLowerCase().startsWith('e2e_'))
      .sort((a, b) => b.serverTimeMs - a.serverTimeMs);

    const totalShopPurchases = allTx.filter((t) => t.txType === 'shop_purchase').length;
    const suspiciousRecords = allTx.filter((t) => t.txType === 'suspicious_flag').slice(0, 80);
    const transactions = allTx
      .filter((t) => t.txType !== 'suspicious_flag' || t.rewardId !== 'click_batch')
      .slice(0, 100);

    res.json({
      ok: true,
      totalFireworksEarned,
      totalFireworksSpent,
      totalWheelSpins,
      totalShopPurchases,
      participatingPlayers,
      rewardCounts,
      transactions,
      suspiciousRecords,
      serverTimeMs: Date.now(),
    });
  });

  const isCompiledProdBundle = path.basename(__filename) === 'server.js';
  const isProd =
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE) ||
    isCompiledProdBundle;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexFile = path.resolve(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      console.warn(`Warning: production build not found at ${indexFile}. Run "npm run build".`);
    }
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const rawPort = process.env.PORT?.trim();
  const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : Number.NaN;
  const port =
    Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : 3000;

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(
      `Click the Coin server (${isProd ? 'production' : 'development'}) listening on http://0.0.0.0:${port}`
    );
  });

  server.on('error', (err) => {
    console.error('Failed to bind server port:', err);
    process.exit(1);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing HTTP server…`);
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

if (process.env.CLICK_THE_COIN_NO_AUTO_START !== '1') {
  startServer().catch((err) => {
    console.error('Fatal server startup error:', err);
    process.exit(1);
  });
}
