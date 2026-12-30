export type NavTab =
  | 'home'
  | 'coins'
  | 'shop'
  | 'achievements'
  | 'leaderboard'
  | 'profile'
  | 'admin';

export type CoinCategory =
  | 'Bronze'
  | 'Silver'
  | 'Gold'
  | 'Platinum'
  | 'Diamond'
  | 'Emerald'
  | 'Legendary'
  | 'Premium'
  | 'Event';

export interface CoinDefinition {
  id: string;
  name: string;
  category: CoinCategory;
  multiplier: number;
  price: number;
  fireworksPrice?: number;
  description: string;
  imageUrl?: string;
  imageScale?: number;
  rimGradient: string;
  glowColor: string;
  accentColor: string;
  isPremium?: boolean;
  isEvent?: boolean;
  eventSource?: 'shop' | 'wheel' | 'both';
  part2Only?: boolean;
  usdPrice?: number;
  animationStyle:
    | 'warm'
    | 'sheen'
    | 'pulse'
    | 'prism'
    | 'emerald'
    | 'legendary'
    | 'admin'
    | 'owner'
    | 'firework'
    | 'galaxy'
    | 'coin_2027'
    | 'coin_2027_movies';
}

export type PremiumProductId = 'x2_money' | 'admin_coin' | 'owner_coin';

export interface PremiumProductDefinition {
  id: PremiumProductId;
  name: string;
  priceUsd: number;
  priceLabel: string;
  tagline: string;
  description: string;
  effectLabel: string;
  coinId?: string;
  badgeLabel: string;
  accentColor: string;
  surfaceGradient: string;
  highlights: string[];
}

export type UpgradeKind = 'click' | 'mps';

export interface UpgradeDefinition {
  id: string;
  kind: UpgradeKind;
  name: string;
  description: string;
  baseCost: number;
  costGrowth: number;
  /** Exact flat bonus added per level before coin and rebirth multipliers */
  baseGain: number;
  maxLevel: number;
  /** Optional display milestone examples shown cleanly in UI */
  tierLabel: string;
}

export interface AchievementDefinition {
  id: string;
  title: string;
  description: string;
  rewardCash: number;
  requirementType:
    | 'totalClicks'
    | 'lifetimeEarnings'
    | 'coinsOwned'
    | 'totalUpgradeLevels'
    | 'mpsBase'
    | 'rebirthCount'
    | 'loginStreak';
  targetValue: number;
}

export interface DailyRewardDefinition {
  day: number;
  rewardCash: number;
  label: string;
  bonusMultiplierNote?: string;
}

export interface PlayerSaveData {
  ownerId: string;
  username: string;
  balance: number;
  lifetimeEarnings: number;
  maxLifetimeEarnings: number;
  runEarnings: number;
  totalClicks: number;
  clickUpgradeLevels: Record<string, number>;
  mpsUpgradeLevels: Record<string, number>;
  ownedCoinIds: string[];
  equippedCoinId: string;
  claimedAchievementIds: string[];
  rebirthCount: number;
  loginStreak: number;
  lastDailyClaimDate: string; // YYYY-MM-DD in UTC, or ""
  isVerifiedOwner: boolean;
  hasDoubleMoney?: boolean;
  premiumPurchases?: string[];
  lastSavedAtMs: number;
  createdAtMs: number;
}

export interface LeaderboardEntry {
  userId: string;
  username: string;
  lifetimeEarnings: number;
  maxLifetimeEarnings: number;
  moneyPerSecond: number;
  rebirthCount: number;
  equippedCoinId: string;
  coinsOwned: number;
  isVerifiedOwner: boolean;
  updatedAtMs: number;
}

export interface ValidationReceipt {
  accepted: boolean;
  reason?: string;
  maxAllowedDelta: number;
  serverTimeMs: number;
  signature: string;
}

export interface PaymentStatusResponse {
  provider: string;
  integrationMode?: 'widget' | 'redirect';
  widgetScriptUrl?: string;
  merchantId?: string;
  enabled: boolean;
  configured: boolean;
  mode: 'disabled' | 'sandbox' | 'live';
  currency?: string;
  missingEnvVars?: string[];
  message: string;
}

export interface PreparedWidgetCheckout {
  reference: string;
  transactionId: string;
  merchantId: string;
  widgetScriptUrl: string;
  productId: PremiumProductId;
  productName: string;
  amount: number;
  currency: 'USD';
  record: PaymentRecordView;
}

export interface PaymentRecordView {
  transactionId: string;
  reference: string;
  userId: string;
  username: string;
  productId: PremiumProductId;
  productName: string;
  amount: number;
  currency: 'USD';
  provider: string;
  paymentStatus: 'created' | 'pending' | 'succeeded' | 'failed' | 'cancelled';
  deliveryStatus: 'not_delivered' | 'pending_server_writer' | 'delivered' | 'blocked_duplicate';
  eventId: string;
  failureReason?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface BanRecord {
  userId: string;
  username: string;
  reason: string;
  durationLabel: string;
  expiresAtMs: number; // 0 means permanent
  isActive: boolean;
  bannedByUid: string;
  bannedByUsername: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AnnouncementRecord {
  id: string;
  title: string;
  message: string;
  category: 'update' | 'maintenance' | 'event' | 'notice';
  isActive: boolean;
  createdByUid: string;
  createdByUsername: string;
  createdAtMs: number;
}

export interface GameConfig {
  maintenanceMode: boolean;
  shopEnabled: boolean;
  leaderboardEnabled: boolean;
  dailyRewardsEnabled: boolean;
  eventActive: boolean;
  eventName: string;
  eventMultiplier: number;
  dailyRewardMultiplier: number;
  updatedByUid: string;
  updatedByUsername: string;
  updatedAtMs: number;
}

export type AdminGrantItemType =
  | 'money'
  | 'coin'
  | 'premium'
  | 'upgrade'
  | 'rebirth'
  | 'reward';

export interface AdminGrantRecord {
  id: string;
  targetUserId: string;
  targetUsername: string;
  adminUid: string;
  adminUsername: string;
  itemType: AdminGrantItemType;
  itemId: string;
  itemLabel: string;
  amount: number;
  note: string;
  createdAtMs: number;
}

export interface AdminLogRecord {
  id: string;
  action: string;
  category: 'give' | 'ban' | 'unban' | 'reset' | 'announcement' | 'config' | 'security';
  adminUid: string;
  adminUsername: string;
  targetUserId: string;
  targetUsername: string;
  summary: string;
  createdAtMs: number;
}

export interface PremiumOrderRecord {
  id: string;
  userId: string;
  username: string;
  productId: string;
  amountUsd: number;
  provider: string;
  status: 'pending' | 'verified' | 'rejected' | 'flagged';
  eventId: string;
  createdAtMs: number;
}

export type TempBoostMultiplier = 1 | 2 | 4 | 5 | 10;

export type WheelRewardId =
  | 'money_5m'
  | 'coin_firework'
  | 'boost_x2_10m'
  | 'boost_x4_10m'
  | 'fireworks_100'
  | 'fireworks_500'
  | 'coin_galaxy_blast'
  | 'coin_2027'
  | 'money_100b'
  | 'boost_x10_10m'
  | 'boost_x5_10m'
  | 'fireworks_1000'
  | 'coin_2027_movies'
  | 'fireworks_10000';

export interface WheelRewardDefinition {
  id: WheelRewardId;
  label: string;
  shortLabel: string;
  /** Out of 1000 exact slots so probabilities sum to exactly 100.0% */
  weight: number;
  probabilityPercent: number;
  color: string;
  textColor: string;
  kind: 'money' | 'coin' | 'boost' | 'fireworks';
  moneyAmount?: number;
  fireworksAmount?: number;
  coinId?: string;
  boostMultiplier?: 2 | 4 | 5 | 10;
  boostDurationMs?: number;
}

export type CurrencyExpirationPolicy = 'preserve' | 'freeze' | 'convert_disabled';

export interface NewYearEventConfig {
  eventId: string;
  title: string;
  enabled: boolean;
  deadlineIso: string;
  deadlineMs: number;
  timezone: string;
  currencyExpirationPolicy: CurrencyExpirationPolicy;
  part2ReleaseIso?: string;
  part2ReleaseMs?: number;
  part2Timezone?: string;
  updatedByUid: string;
  updatedByUsername: string;
  updatedAtMs: number;
}

export interface PlayerEventProgress {
  userId: string;
  username: string;
  fireworksBalance: number;
  totalFireworksEarned: number;
  totalFireworksSpent: number;
  validatedEventClicks: number;
  rewardedClickCycles: number;
  ownedEventCoinIds: string[];
  wheelSpinsCount: number;
  wheelRewardCounts: Record<string, number>;
  activeBoostMultiplier: TempBoostMultiplier;
  activeBoostStartedAtMs: number;
  activeBoostExpiresAtMs: number;
  lastClickRecordedAtMs: number;
  lastSpinAtMs: number;
  updatedAtMs: number;
}

export type EventTransactionType =
  | 'click_reward'
  | 'wheel_spin'
  | 'shop_purchase'
  | 'suspicious_flag';

export interface EventTransactionRecord {
  id: string;
  userId: string;
  username: string;
  txType: EventTransactionType;
  rewardId: string;
  label: string;
  fireworksDelta: number;
  moneyDelta: number;
  coinId: string;
  alreadyOwned?: boolean;
  serverTimeMs: number;
}

export interface EventAdminStatsResponse {
  totalFireworksEarned: number;
  totalFireworksSpent: number;
  totalWheelSpins: number;
  totalShopPurchases: number;
  participatingPlayers: number;
  rewardCounts: Record<string, number>;
  transactions: EventTransactionRecord[];
  suspiciousRecords: EventTransactionRecord[];
  serverTimeMs: number;
}
