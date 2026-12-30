import type {
  NewYearEventConfig,
  PlayerEventProgress,
  TempBoostMultiplier,
  WheelRewardDefinition,
  WheelRewardId,
} from './types.js';

// Pure shared constants and helpers for the New Year's Fireworks Festival (safe on both client & server.ts)

export const NEW_YEAR_EVENT_ID = 'newYear2027';
export const NEW_YEAR_EVENT_TITLE = "New Year's Fireworks Festival";
export const CLICKS_PER_FIREWORKS_REWARD = 250;
export const FIREWORKS_PER_CLICK_CYCLE = 500;
export const NEW_YEAR_WHEEL_COST = 1_000_000_000; // $1,000,000,000 normal money
export const WHEEL_TOTAL_WEIGHT = 1000; // Exact 100.0%
export const TEMP_BOOST_DURATION_MS = 10 * 60 * 1000; // 10 minutes
export const TEMP_BOOST_MAX_STACKED_MS = 60 * 60 * 1000; // Cap same-tier extension at 60 minutes

/** December 31, 2026 at 00:00:00 Botswana Time (Africa/Gaborone, UTC+2) = 2026-12-30T22:00:00.000Z */
export const PART2_RELEASE_ISO = '2026-12-30T22:00:00.000Z';
export const PART2_RELEASE_MS = Date.parse(PART2_RELEASE_ISO);
export const PART2_TIMEZONE = 'Africa/Gaborone';

/** Upcoming January 5, 2027 end-of-day (PST / UTC-8), configurable from the Owner Admin Panel. */
export const DEFAULT_NEW_YEAR_DEADLINE_ISO = '2027-01-06T07:59:59.000Z';
export const DEFAULT_NEW_YEAR_TIMEZONE = 'America/Los_Angeles';

export const DEFAULT_NEW_YEAR_EVENT_CONFIG: NewYearEventConfig = {
  eventId: NEW_YEAR_EVENT_ID,
  title: NEW_YEAR_EVENT_TITLE,
  enabled: true,
  deadlineIso: DEFAULT_NEW_YEAR_DEADLINE_ISO,
  deadlineMs: Date.parse(DEFAULT_NEW_YEAR_DEADLINE_ISO),
  timezone: DEFAULT_NEW_YEAR_TIMEZONE,
  currencyExpirationPolicy: 'preserve',
  part2ReleaseIso: PART2_RELEASE_ISO,
  part2ReleaseMs: PART2_RELEASE_MS,
  part2Timezone: PART2_TIMEZONE,
  updatedByUid: '',
  updatedByUsername: '',
  updatedAtMs: 0,
};

/**
 * Exact 7 New Year's Wheel rewards summing to exactly 1000 slots (100.0%).
 * DO NOT alter these weights/probabilities.
 */
export const NEW_YEAR_WHEEL_REWARDS: WheelRewardDefinition[] = [
  {
    id: 'money_5m',
    label: '+$5,000,000',
    shortLabel: '+$5M',
    weight: 430,
    probabilityPercent: 43,
    color: '#1E3A8A',
    textColor: '#F8FAFC',
    kind: 'money',
    moneyAmount: 5_000_000,
  },
  {
    id: 'coin_firework',
    label: 'Firework Coin (750×)',
    shortLabel: 'Firework Coin',
    weight: 10,
    probabilityPercent: 1,
    color: '#7E22CE',
    textColor: '#FEF08A',
    kind: 'coin',
    coinId: 'firework_coin',
  },
  {
    id: 'boost_x2_10m',
    label: 'x2 Money (10 min)',
    shortLabel: '2× (10m)',
    weight: 85,
    probabilityPercent: 8.5,
    color: '#0369A1',
    textColor: '#F8FAFC',
    kind: 'boost',
    boostMultiplier: 2,
    boostDurationMs: TEMP_BOOST_DURATION_MS,
  },
  {
    id: 'boost_x4_10m',
    label: 'x4 Money (10 min)',
    shortLabel: '4× (10m)',
    weight: 40,
    probabilityPercent: 4,
    color: '#B45309',
    textColor: '#FFFBEB',
    kind: 'boost',
    boostMultiplier: 4,
    boostDurationMs: TEMP_BOOST_DURATION_MS,
  },
  {
    id: 'fireworks_100',
    label: '+100 Fireworks',
    shortLabel: '+100 FW',
    weight: 340,
    probabilityPercent: 34,
    color: '#312E81',
    textColor: '#F8FAFC',
    kind: 'fireworks',
    fireworksAmount: 100,
  },
  {
    id: 'fireworks_500',
    label: '+500 Fireworks',
    shortLabel: '+500 FW',
    weight: 90,
    probabilityPercent: 9,
    color: '#5B21B6',
    textColor: '#FEF08A',
    kind: 'fireworks',
    fireworksAmount: 500,
  },
  {
    id: 'coin_galaxy_blast',
    label: 'Galaxy Blast Coin (2,500×)',
    shortLabel: 'Galaxy Blast',
    weight: 5,
    probabilityPercent: 0.5,
    color: '#D97706',
    textColor: '#0F172A',
    kind: 'coin',
    coinId: 'galaxy_blast_coin',
  },
];

/**
 * Exact 7 New Year's Part 2 Wheel rewards summing to exactly 1000 slots (100.0%).
 * Active automatically once Dec 31, 2026 00:00:00 Africa/Gaborone (UTC+2) arrives.
 */
export const NEW_YEAR_PART2_WHEEL_REWARDS: WheelRewardDefinition[] = [
  {
    id: 'coin_2027',
    label: '2027 Coin (5,000×)',
    shortLabel: '2027 Coin',
    weight: 2,
    probabilityPercent: 0.2,
    color: '#F59E0B',
    textColor: '#0F172A',
    kind: 'coin',
    coinId: 'coin_2027',
  },
  {
    id: 'money_100b',
    label: '+$100B',
    shortLabel: '+$100B',
    weight: 650,
    probabilityPercent: 65,
    color: '#1E3A8A',
    textColor: '#F8FAFC',
    kind: 'money',
    moneyAmount: 100_000_000_000,
  },
  {
    id: 'boost_x10_10m',
    label: 'x10 Money (10 min)',
    shortLabel: '10× (10m)',
    weight: 10,
    probabilityPercent: 1,
    color: '#9333EA',
    textColor: '#FEF08A',
    kind: 'boost',
    boostMultiplier: 10,
    boostDurationMs: TEMP_BOOST_DURATION_MS,
  },
  {
    id: 'boost_x5_10m',
    label: 'x5 Money (10 min)',
    shortLabel: '5× (10m)',
    weight: 50,
    probabilityPercent: 5,
    color: '#0284C7',
    textColor: '#F8FAFC',
    kind: 'boost',
    boostMultiplier: 5,
    boostDurationMs: TEMP_BOOST_DURATION_MS,
  },
  {
    id: 'fireworks_1000',
    label: '+1,000 Fireworks',
    shortLabel: '+1,000 FW',
    weight: 233,
    probabilityPercent: 23.3,
    color: '#312E81',
    textColor: '#F8FAFC',
    kind: 'fireworks',
    fireworksAmount: 1_000,
  },
  {
    id: 'coin_2027_movies',
    label: '2027 Movies Coin (2,750×)',
    shortLabel: '2027 Movies',
    weight: 5,
    probabilityPercent: 0.5,
    color: '#4F46E5',
    textColor: '#FEF08A',
    kind: 'coin',
    coinId: 'coin_2027_movies',
  },
  {
    id: 'fireworks_10000',
    label: '+10,000 Fireworks',
    shortLabel: '+10,000 FW',
    weight: 50,
    probabilityPercent: 5,
    color: '#6D28D9',
    textColor: '#FEF08A',
    kind: 'fireworks',
    fireworksAmount: 10_000,
  },
];

export const ALL_WHEEL_REWARDS: WheelRewardDefinition[] = [
  ...NEW_YEAR_WHEEL_REWARDS,
  ...NEW_YEAR_PART2_WHEEL_REWARDS,
];

export function isNewYearPart2Released(nowMs: number): boolean {
  return Number.isFinite(nowMs) && nowMs >= PART2_RELEASE_MS;
}

export function getPart2CountdownMs(nowMs: number): number {
  if (!Number.isFinite(nowMs)) return Math.max(0, PART2_RELEASE_MS);
  return Math.max(0, PART2_RELEASE_MS - nowMs);
}

export function getActiveWheelRewards(nowMs: number): WheelRewardDefinition[] {
  return isNewYearPart2Released(nowMs) ? NEW_YEAR_PART2_WHEEL_REWARDS : NEW_YEAR_WHEEL_REWARDS;
}

export function getWheelRewardById(id: string): WheelRewardDefinition | undefined {
  return ALL_WHEEL_REWARDS.find((r) => r.id === id);
}

/** Deterministic lookup from a server-generated integer roll in [0, 999]. */
export function selectWheelRewardFromRoll(
  roll: number,
  rewards: WheelRewardDefinition[] = NEW_YEAR_WHEEL_REWARDS
): WheelRewardDefinition {
  const safeRoll = Math.max(0, Math.min(WHEEL_TOTAL_WEIGHT - 1, Math.floor(roll)));
  let cursor = 0;
  for (const reward of rewards) {
    cursor += reward.weight;
    if (safeRoll < cursor) {
      return reward;
    }
  }
  return rewards[0];
}

export function isNewYearEventLive(
  config: Pick<NewYearEventConfig, 'enabled' | 'deadlineMs'>,
  nowMs: number
): boolean {
  return Boolean(config.enabled) && Number.isFinite(config.deadlineMs) && nowMs < config.deadlineMs;
}

export function createInitialEventProgress(
  userId: string,
  username: string
): PlayerEventProgress {
  return {
    userId,
    username,
    fireworksBalance: 0,
    totalFireworksEarned: 0,
    totalFireworksSpent: 0,
    validatedEventClicks: 0,
    rewardedClickCycles: 0,
    ownedEventCoinIds: [],
    wheelSpinsCount: 0,
    wheelRewardCounts: {},
    activeBoostMultiplier: 1,
    activeBoostStartedAtMs: 0,
    activeBoostExpiresAtMs: 0,
    lastClickRecordedAtMs: 0,
    lastSpinAtMs: 0,
    updatedAtMs: Date.now(),
  };
}

export function normalizeTempBoostMultiplier(value: unknown): TempBoostMultiplier {
  if (value === 10) return 10;
  if (value === 5) return 5;
  if (value === 4) return 4;
  if (value === 2) return 2;
  return 1;
}

export function getActiveTempBoostMultiplier(
  eventProgress: Pick<PlayerEventProgress, 'activeBoostMultiplier' | 'activeBoostExpiresAtMs'> | null,
  serverNowMs: number
): TempBoostMultiplier {
  if (!eventProgress) return 1;
  if (
    !Number.isFinite(eventProgress.activeBoostExpiresAtMs) ||
    eventProgress.activeBoostExpiresAtMs <= serverNowMs
  ) {
    return 1;
  }
  return normalizeTempBoostMultiplier(eventProgress.activeBoostMultiplier);
}

export function getRemainingBoostMs(
  eventProgress: Pick<PlayerEventProgress, 'activeBoostMultiplier' | 'activeBoostExpiresAtMs'> | null,
  serverNowMs: number
): number {
  if (!eventProgress || getActiveTempBoostMultiplier(eventProgress, serverNowMs) === 1) {
    return 0;
  }
  return Math.max(0, eventProgress.activeBoostExpiresAtMs - serverNowMs);
}

/** Applies a newly won temporary multiplier without stacking multiplicatively (never produces 8x, 20x, etc.). */
export function computeNextTempBoostState(
  current: Pick<
    PlayerEventProgress,
    'activeBoostMultiplier' | 'activeBoostStartedAtMs' | 'activeBoostExpiresAtMs'
  >,
  wonMultiplier: 2 | 4 | 5 | 10,
  durationMs: number,
  nowMs: number
): {
  activeBoostMultiplier: 2 | 4 | 5 | 10;
  activeBoostStartedAtMs: number;
  activeBoostExpiresAtMs: number;
} {
  const currentTier = normalizeTempBoostMultiplier(current.activeBoostMultiplier);
  const isCurrentActive = current.activeBoostExpiresAtMs > nowMs && currentTier > 1;

  if (!isCurrentActive) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: nowMs,
      activeBoostExpiresAtMs: nowMs + durationMs,
    };
  }

  // Upgrading lower -> higher tier grants full higher tier for a fresh duration
  if (wonMultiplier > currentTier) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: nowMs,
      activeBoostExpiresAtMs: nowMs + durationMs,
    };
  }

  // Same tier extends remaining time up to the 60-minute cap
  if (wonMultiplier === currentTier) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: current.activeBoostStartedAtMs || nowMs,
      activeBoostExpiresAtMs: Math.min(
        nowMs + TEMP_BOOST_MAX_STACKED_MS,
        current.activeBoostExpiresAtMs + durationMs
      ),
    };
  }

  // Never downgrade a higher active boost to a lower tier; preserve higher boost unchanged.
  const activeHigherTier: 2 | 4 | 5 | 10 =
    currentTier === 10 ? 10 : currentTier === 5 ? 5 : currentTier === 4 ? 4 : 2;
  return {
    activeBoostMultiplier: activeHigherTier,
    activeBoostStartedAtMs: current.activeBoostStartedAtMs || nowMs,
    activeBoostExpiresAtMs: Math.min(
      nowMs + TEMP_BOOST_MAX_STACKED_MS,
      current.activeBoostExpiresAtMs
    ),
  };
}

export function formatCountdownParts(remainingMs: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  const safe = Math.max(0, Math.floor(remainingMs / 1000));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  return { days, hours, minutes, seconds };
}

export function formatRemainingDuration(ms: number): string {
  if (ms <= 0) return '0:00';
  const totalSec = Math.ceil(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function getClickCycleProgress(validatedClicks: number): {
  currentInCycle: number;
  target: number;
  percent: number;
  completedCycles: number;
  totalFireworksFromClicks: number;
} {
  const safe = Math.max(0, Math.floor(validatedClicks));
  const completedCycles = Math.floor(safe / CLICKS_PER_FIREWORKS_REWARD);
  const currentInCycle = safe % CLICKS_PER_FIREWORKS_REWARD;
  return {
    currentInCycle,
    target: CLICKS_PER_FIREWORKS_REWARD,
    percent: (currentInCycle / CLICKS_PER_FIREWORKS_REWARD) * 100,
    completedCycles,
    totalFireworksFromClicks: completedCycles * FIREWORKS_PER_CLICK_CYCLE,
  };
}

export function getWheelRewardProbabilitySum(
  rewards: WheelRewardDefinition[] = NEW_YEAR_WHEEL_REWARDS
): number {
  return rewards.reduce((sum, r) => sum + r.weight, 0);
}

export type { WheelRewardId };
