import type {
  AchievementDefinition,
  CoinCategory,
  CoinDefinition,
  DailyRewardDefinition,
  GameConfig,
  PlayerSaveData,
  PremiumProductDefinition,
  UpgradeDefinition,
} from './types.js';

// Pure economy and catalog module (no React, Firebase, or asset imports so server.ts can share it)

export const BASE_CLICK_VALUE = 0.01;
export const MAX_OFFLINE_SECONDS = 8 * 60 * 60; // 8 hours
export const MIN_OFFLINE_SECONDS = 15;
export const PART1_MAX_REBIRTH_LEVEL = 10;
export const MAX_REBIRTH_LEVEL = 15;
export const REBIRTH_BASE_THRESHOLD = 10_000;
export const REBIRTH_MULTIPLIER_PER_LEVEL = 1; // +1x per rebirth level (Level 1 = x2 ... Level 15 = x16)

export interface RebirthTier {
  level: number;
  requiredMoney: number;
  multiplier: number;
}

export const REBIRTH_TIERS: readonly RebirthTier[] = [
  { level: 1, requiredMoney: 10_000, multiplier: 2 },
  { level: 2, requiredMoney: 100_000, multiplier: 3 },
  { level: 3, requiredMoney: 1_000_000, multiplier: 4 },
  { level: 4, requiredMoney: 10_000_000, multiplier: 5 },
  { level: 5, requiredMoney: 100_000_000, multiplier: 6 },
  { level: 6, requiredMoney: 1_000_000_000, multiplier: 7 },
  { level: 7, requiredMoney: 10_000_000_000, multiplier: 8 },
  { level: 8, requiredMoney: 100_000_000_000, multiplier: 9 },
  { level: 9, requiredMoney: 1_000_000_000_000, multiplier: 10 },
  { level: 10, requiredMoney: 10_000_000_000_000, multiplier: 11 },
  { level: 11, requiredMoney: 100_000_000_000_000, multiplier: 12 },
  { level: 12, requiredMoney: 1_000_000_000_000_000, multiplier: 13 },
  { level: 13, requiredMoney: 10_000_000_000_000_000, multiplier: 14 },
  { level: 14, requiredMoney: 100_000_000_000_000_000, multiplier: 15 },
  { level: 15, requiredMoney: 1_000_000_000_000_000_000, multiplier: 16 },
] as const;

export function getMaxRebirthLevelForTime(part2Released: boolean): number {
  return part2Released ? MAX_REBIRTH_LEVEL : PART1_MAX_REBIRTH_LEVEL;
}

export function getRebirthTiersForRelease(part2Released: boolean): readonly RebirthTier[] {
  return part2Released ? REBIRTH_TIERS : REBIRTH_TIERS.slice(0, PART1_MAX_REBIRTH_LEVEL);
}

export const COIN_CATEGORIES: CoinCategory[] = [
  'Bronze',
  'Silver',
  'Gold',
  'Platinum',
  'Diamond',
  'Emerald',
  'Legendary',
];

export const COINS: CoinDefinition[] = [
  {
    id: 'bronze_starter',
    name: 'Copper Penny',
    category: 'Bronze',
    multiplier: 1,
    price: 0,
    description: 'Your classic starter coin. Simple, warm, and ready to mint your fortune.',
    rimGradient: 'linear-gradient(135deg, #D99B66 0%, #8C4E27 55%, #C97D45 100%)',
    glowColor: 'rgba(191, 118, 63, 0.28)',
    accentColor: '#A15A2A',
    animationStyle: 'warm',
  },
  {
    id: 'bronze_crest',
    name: 'Antique Bronze',
    category: 'Bronze',
    multiplier: 1.5,
    price: 15,
    description: 'An engraved heritage medallion polished to a bright honey-bronze gleam.',
    rimGradient: 'linear-gradient(135deg, #E6B17A 0%, #7A441F 52%, #D49458 100%)',
    glowColor: 'rgba(180, 108, 48, 0.34)',
    accentColor: '#8B4D1E',
    animationStyle: 'warm',
  },
  {
    id: 'silver_crown',
    name: 'Sterling Crown',
    category: 'Silver',
    multiplier: 2.5,
    price: 120,
    description: 'Struck from brushed sterling silver with a raised royal crest.',
    imageUrl: './src/assets/images/coin_silver_1798441891524.jpg',
    imageScale: 1.14,
    rimGradient: 'linear-gradient(135deg, #E2E8F0 0%, #64748B 50%, #F1F5F9 100%)',
    glowColor: 'rgba(100, 116, 139, 0.28)',
    accentColor: '#475569',
    animationStyle: 'sheen',
  },
  {
    id: 'gold_sovereign',
    name: 'Gold Sovereign',
    category: 'Gold',
    multiplier: 5,
    price: 1200,
    description: 'Pure 24-karat sovereign minted with an eight-point sunburst emblem.',
    imageUrl: './src/assets/images/coin_gold_1798441890709.jpg',
    imageScale: 1.22,
    rimGradient: 'linear-gradient(135deg, #FDE68A 0%, #B45309 50%, #F59E0B 100%)',
    glowColor: 'rgba(217, 155, 30, 0.38)',
    accentColor: '#B45309',
    animationStyle: 'pulse',
  },
  {
    id: 'gold_imperial',
    name: 'Imperial Gold',
    category: 'Gold',
    multiplier: 10,
    price: 9500,
    description: 'Fluted dual-tone gold framed with laurel engraving for rapid coin runs.',
    rimGradient: 'linear-gradient(135deg, #FEF08A 0%, #A16207 48%, #FBBF24 100%)',
    glowColor: 'rgba(234, 179, 8, 0.42)',
    accentColor: '#92400E',
    animationStyle: 'pulse',
  },
  {
    id: 'platinum_prism',
    name: 'Platinum Prism',
    category: 'Platinum',
    multiplier: 25,
    price: 65000,
    description: 'Precision beveled icy platinum bearing a luminous hexagonal core.',
    imageUrl: './src/assets/images/coin_platinum_1798441892280.jpg',
    imageScale: 1.17,
    rimGradient: 'linear-gradient(135deg, #F1F5F9 0%, #475569 50%, #CBD5E1 100%)',
    glowColor: 'rgba(71, 108, 148, 0.34)',
    accentColor: '#334155',
    animationStyle: 'sheen',
  },
  {
    id: 'diamond_star',
    name: 'Diamond Star',
    category: 'Diamond',
    multiplier: 60,
    price: 450000,
    description: 'White-gold bezel inlaid with a brilliant faceted sky-blue diamond.',
    imageUrl: './src/assets/images/coin_diamond_1798441893179.jpg',
    imageScale: 1.2,
    rimGradient: 'linear-gradient(135deg, #E0F2FE 0%, #0284C7 50%, #BAE6FD 100%)',
    glowColor: 'rgba(14, 165, 233, 0.36)',
    accentColor: '#0369A1',
    animationStyle: 'prism',
  },
  {
    id: 'emerald_relic',
    name: 'Emerald Relic',
    category: 'Emerald',
    multiplier: 150,
    price: 3500000,
    description: 'Antique gold laurel coin holding a vivid cut jade-emerald centerpiece.',
    imageUrl: './src/assets/images/coin_emerald_1798441893534.jpg',
    imageScale: 1.2,
    rimGradient: 'linear-gradient(135deg, #A7F3D0 0%, #047857 48%, #FBBF24 100%)',
    glowColor: 'rgba(16, 185, 129, 0.36)',
    accentColor: '#047857',
    animationStyle: 'emerald',
  },
  {
    id: 'legendary_aurora',
    name: 'Celestial Legendary',
    category: 'Legendary',
    multiplier: 500,
    price: 25000000,
    description: 'Sculpted rose-gold sunburst with an iridescent aurora star core.',
    imageUrl: './src/assets/images/coin_legendary_1798441893051.jpg',
    imageScale: 1.2,
    rimGradient: 'linear-gradient(135deg, #FDE68A 0%, #F472B6 35%, #38BDF8 68%, #34D399 100%)',
    glowColor: 'rgba(245, 158, 11, 0.44)',
    accentColor: '#B45309',
    animationStyle: 'legendary',
  },
  {
    id: 'admin_coin',
    name: 'Admin Coin',
    category: 'Premium',
    multiplier: 1000,
    price: 0,
    usdPrice: 10,
    isPremium: true,
    description: 'Brushed obsidian titanium medallion pulsing with royal sapphire runes and a shield-star crest.',
    imageUrl: './src/assets/images/coin_admin_1798451320010.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #60A5FA 0%, #1E3A8A 48%, #F59E0B 100%)',
    glowColor: 'rgba(37, 99, 235, 0.45)',
    accentColor: '#1D4ED8',
    animationStyle: 'admin',
  },
  {
    id: 'owner_coin',
    name: 'Owner Coin',
    category: 'Premium',
    multiplier: 10000,
    price: 0,
    usdPrice: 15,
    isPremium: true,
    description: 'Supreme 24-karat sunburst crown inlaid with sapphire and diamond facets crafted exclusively for owners.',
    imageUrl: './src/assets/images/coin_owner_1798451321117.jpg',
    imageScale: 1.28,
    rimGradient: 'linear-gradient(135deg, #FEF08A 0%, #D99B1E 35%, #2563EB 72%, #FDE68A 100%)',
    glowColor: 'rgba(217, 155, 30, 0.56)',
    accentColor: '#92400E',
    animationStyle: 'owner',
  },
  // New Year's Fireworks Festival Event Coins (7 shop coins + 1 wheel-exclusive coin)
  {
    id: 'sparkler_coin',
    name: 'Sparkler Coin',
    category: 'Event',
    multiplier: 50,
    price: 0,
    fireworksPrice: 500,
    isEvent: true,
    eventSource: 'shop',
    description: 'Golden handheld sparkler blazing with dancing amber-gold sparks to ring in the New Year.',
    rimGradient: 'linear-gradient(135deg, #FEF08A 0%, #D97706 50%, #FDE68A 100%)',
    glowColor: 'rgba(251, 191, 36, 0.42)',
    accentColor: '#D97706',
    animationStyle: 'firework',
  },
  {
    id: 'rocket_coin',
    name: 'Rocket Coin',
    category: 'Event',
    multiplier: 100,
    price: 0,
    fireworksPrice: 1000,
    isEvent: true,
    eventSource: 'shop',
    description: 'Crimson festival rocket blasting skyward on twin plumes of molten golden flame.',
    imageUrl: './src/assets/images/coin_rocket_1798537107207.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #FCA5A5 0%, #B91C1C 45%, #F59E0B 100%)',
    glowColor: 'rgba(239, 68, 68, 0.42)',
    accentColor: '#DC2626',
    animationStyle: 'firework',
  },
  {
    id: 'firecracker_coin',
    name: 'Firecracker Coin',
    category: 'Event',
    multiplier: 200,
    price: 0,
    fireworksPrice: 2500,
    isEvent: true,
    eventSource: 'shop',
    description: 'Traditional red-and-gold festival firecracker bursting with crackling midnight shimmer.',
    rimGradient: 'linear-gradient(135deg, #FDE047 0%, #DC2626 52%, #991B1B 100%)',
    glowColor: 'rgba(245, 158, 11, 0.44)',
    accentColor: '#B91C1C',
    animationStyle: 'firework',
  },
  {
    id: 'gorilla_bomb_coin',
    name: 'Gorilla Bomb Coin',
    category: 'Event',
    multiplier: 350,
    price: 0,
    fireworksPrice: 5000,
    isEvent: true,
    eventSource: 'shop',
    description: 'Heavy antique gold medallion forged with a roaring golden gorilla and blast shockwave rays.',
    imageUrl: './src/assets/images/coin_gorilla_bomb_1798537106130.jpg',
    imageScale: 1.26,
    rimGradient: 'linear-gradient(135deg, #FDE68A 0%, #92400E 52%, #F59E0B 100%)',
    glowColor: 'rgba(217, 119, 6, 0.46)',
    accentColor: '#B45309',
    animationStyle: 'firework',
  },
  {
    id: 'comet_coin',
    name: 'Comet Coin',
    category: 'Event',
    multiplier: 500,
    price: 0,
    fireworksPrice: 10000,
    isEvent: true,
    eventSource: 'shop',
    description: 'Luminous blue and violet comet streaking gracefully across a starry midnight sky.',
    rimGradient: 'linear-gradient(135deg, #93C5FD 0%, #4F46E5 50%, #C084FC 100%)',
    glowColor: 'rgba(99, 102, 241, 0.48)',
    accentColor: '#4F46E5',
    animationStyle: 'galaxy',
  },
  {
    id: 'firework_coin',
    name: 'Firework Coin',
    category: 'Event',
    multiplier: 750,
    price: 0,
    isEvent: true,
    eventSource: 'wheel',
    description: 'Exclusive New Year’s Wheel treasure inlaid with radiant gold, white, and violet starburst enamel.',
    imageUrl: './src/assets/images/coin_firework_1798537105729.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #FDE68A 0%, #3B82F6 48%, #9333EA 100%)',
    glowColor: 'rgba(147, 51, 234, 0.48)',
    accentColor: '#7E22CE',
    animationStyle: 'firework',
  },
  {
    id: 'supernova_coin',
    name: 'Supernova Coin',
    category: 'Event',
    multiplier: 1000,
    price: 0,
    fireworksPrice: 25000,
    isEvent: true,
    eventSource: 'shop',
    description: 'Radiant 24-karat exploding star radiating luminous golden supernova beams in every direction.',
    imageUrl: './src/assets/images/coin_supernova_1798537105688.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #FFFBEB 0%, #F59E0B 48%, #B45309 100%)',
    glowColor: 'rgba(245, 158, 11, 0.54)',
    accentColor: '#D97706',
    animationStyle: 'firework',
  },
  {
    id: 'galaxy_blast_coin',
    name: 'Galaxy Blast Coin',
    category: 'Event',
    multiplier: 2500,
    price: 0,
    fireworksPrice: 75000,
    isEvent: true,
    eventSource: 'both',
    description: 'Mythic deep-purple and royal-blue spiral galaxy bursting with cosmic golden energy. Shop or 0.5% Wheel jackpot.',
    imageUrl: './src/assets/images/coin_galaxy_blast_1798537105673.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #C084FC 0%, #2563EB 45%, #FDE68A 100%)',
    glowColor: 'rgba(124, 58, 237, 0.58)',
    accentColor: '#6D28D9',
    animationStyle: 'galaxy',
  },
  {
    id: 'coin_2027_movies',
    name: '2027 Movies Coin',
    category: 'Event',
    multiplier: 2750,
    price: 0,
    isEvent: true,
    eventSource: 'wheel',
    part2Only: true,
    description: 'New Year Part 2 limited edition coin stamped with a golden cinema clapperboard, starry spotlight rays, and 2,750× earnings.',
    imageUrl: './src/assets/images/coin_2027_movies_1798568663207.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #60A5FA 0%, #4F46E5 45%, #FDE047 100%)',
    glowColor: 'rgba(59, 130, 246, 0.58)',
    accentColor: '#3B82F6',
    animationStyle: 'coin_2027_movies',
  },
  {
    id: 'coin_2027',
    name: '2027 Coin',
    category: 'Event',
    multiplier: 5000,
    price: 0,
    isEvent: true,
    eventSource: 'wheel',
    part2Only: true,
    description: 'Ultra-rare New Year Part 2 centerpiece minted in 24k gold with 2027 fireworks relief and a cosmic 5,000× multiplier.',
    imageUrl: './src/assets/images/coin_2027_1798568662400.jpg',
    imageScale: 1.24,
    rimGradient: 'linear-gradient(135deg, #FEF08A 0%, #F59E0B 45%, #9333EA 100%)',
    glowColor: 'rgba(250, 204, 21, 0.65)',
    accentColor: '#F59E0B',
    animationStyle: 'coin_2027',
  },
];

export const REGULAR_COINS: CoinDefinition[] = COINS.filter((c) => !c.isPremium && !c.isEvent);
export const EVENT_COINS: CoinDefinition[] = COINS.filter((c) => c.isEvent);
export const EVENT_SHOP_COINS: CoinDefinition[] = COINS.filter(
  (c) => c.isEvent && (c.eventSource === 'shop' || c.eventSource === 'both')
);
export const EVENT_COIN_IDS: Set<string> = new Set(EVENT_COINS.map((c) => c.id));
export const PREMIUM_COIN_IDS: Set<string> = new Set(
  COINS.filter((c) => c.isPremium).map((c) => c.id)
);

export const PREMIUM_PRODUCTS: PremiumProductDefinition[] = [
  {
    id: 'x2_money',
    name: 'x2 Money',
    priceUsd: 1,
    priceLabel: '$1.00 USD',
    tagline: 'Permanent Double Income Pass',
    description: 'Doubles all money earned from both active clicking and passive Money Per Second upgrades forever.',
    effectLabel: '2× All Earnings',
    badgeLabel: 'Permanent Pass',
    accentColor: '#047857',
    surfaceGradient: 'linear-gradient(135deg, #ECFDF5 0%, #FFFFFF 65%, #FFFBF0 100%)',
    highlights: [
      'Applies to clicking income',
      'Applies to passive MPS income',
      'Stacks with coins & rebirths',
      'Permanent one-time unlock',
    ],
  },
  {
    id: 'admin_coin',
    name: 'Admin Coin',
    priceUsd: 10,
    priceLabel: '$10.00 USD',
    tagline: 'Elite Sapphire Shield Medallion',
    description: 'Unlocks the exclusive Admin Coin featuring a titanium-and-sapphire rune bezel with animated aura effects.',
    effectLabel: '1,000× Coin Multiplier',
    coinId: 'admin_coin',
    badgeLabel: 'Premium Coin',
    accentColor: '#1D4ED8',
    surfaceGradient: 'linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 60%, #F8FAFC 100%)',
    highlights: [
      '1,000× income multiplier',
      'Unique obsidian & sapphire design',
      'Animated rune halo & sheen',
      'Permanent ownership once verified',
    ],
  },
  {
    id: 'owner_coin',
    name: 'Owner Coin',
    priceUsd: 15,
    priceLabel: '$15.00 USD',
    tagline: 'Mythic Royal Crown Edition',
    description: 'Unlocks the supreme Owner Coin sculpted in 24-karat gold sunburst with sapphire and white diamond inlays.',
    effectLabel: '10,000× Coin Multiplier',
    coinId: 'owner_coin',
    badgeLabel: 'Ultimate Edition',
    accentColor: '#92400E',
    surfaceGradient: 'linear-gradient(135deg, #FFF7D6 0%, #FFFFFF 55%, #EFF6FF 100%)',
    highlights: [
      '10,000× income multiplier',
      'Exclusive royal crown artwork',
      'Dual-orbit mythic gold animations',
      'Permanent ownership once verified',
    ],
  },
];

export const DEFAULT_GAME_CONFIG: GameConfig = {
  maintenanceMode: false,
  shopEnabled: true,
  leaderboardEnabled: true,
  dailyRewardsEnabled: true,
  eventActive: false,
  eventName: 'Weekend Gold Rush',
  eventMultiplier: 1,
  dailyRewardMultiplier: 1,
  updatedByUid: '',
  updatedByUsername: '',
  updatedAtMs: 0,
};

export const UPGRADES: UpgradeDefinition[] = [
  // Click Multiplier upgrades
  {
    id: 'click_polish',
    kind: 'click',
    name: 'Coin Polish',
    description: 'Adds +$0.10 base value per level on every tap.',
    baseCost: 0.5,
    costGrowth: 1.52,
    baseGain: 0.1,
    maxLevel: 100,
    tierLabel: 'Tier 1',
  },
  {
    id: 'click_glove',
    kind: 'click',
    name: 'Velvet Gloves',
    description: 'Sharper coin strikes that yield larger rewards.',
    baseCost: 12,
    costGrowth: 1.58,
    baseGain: 0.25,
    maxLevel: 100,
    tierLabel: 'Tier 2',
  },
  {
    id: 'click_press',
    kind: 'click',
    name: 'Gold Stamp',
    description: 'Adds heavy embossed value to every single click.',
    baseCost: 140,
    costGrowth: 1.6,
    baseGain: 1.5,
    maxLevel: 100,
    tierLabel: 'Tier 3',
  },
  {
    id: 'click_die',
    kind: 'click',
    name: 'Precision Die',
    description: 'Industrial mint strike for massive manual taps.',
    baseCost: 2200,
    costGrowth: 1.62,
    baseGain: 12,
    maxLevel: 100,
    tierLabel: 'Tier 4',
  },
  {
    id: 'click_anvil',
    kind: 'click',
    name: 'Royal Hammer',
    description: 'Forges sovereign-grade coins on every click.',
    baseCost: 48000,
    costGrowth: 1.65,
    baseGain: 110,
    maxLevel: 100,
    tierLabel: 'Tier 5',
  },

  // Money Per Second upgrades
  {
    id: 'mps_piggy',
    kind: 'mps',
    name: 'Piggy Bank',
    description: 'Collects loose change automatically every second.',
    baseCost: 4,
    costGrowth: 1.38,
    baseGain: 0.5,
    maxLevel: 150,
    tierLabel: 'Passive 1',
  },
  {
    id: 'mps_jar',
    kind: 'mps',
    name: 'Tip Jar',
    description: 'A bustling jar filling steadily in the background.',
    baseCost: 45,
    costGrowth: 1.42,
    baseGain: 4.5,
    maxLevel: 150,
    tierLabel: 'Passive 2',
  },
  {
    id: 'mps_arcade',
    kind: 'mps',
    name: 'Coin Arcade',
    description: 'Classic arcade cabinets spinning steady income.',
    baseCost: 480,
    costGrowth: 1.45,
    baseGain: 45,
    maxLevel: 150,
    tierLabel: 'Passive 3',
  },
  {
    id: 'mps_mint',
    kind: 'mps',
    name: 'Mini Mint',
    description: 'Continuous coin presses running around the clock.',
    baseCost: 6500,
    costGrowth: 1.48,
    baseGain: 420,
    maxLevel: 150,
    tierLabel: 'Passive 4',
  },
  {
    id: 'mps_vault',
    kind: 'mps',
    name: 'Grand Vault',
    description: 'Interest-bearing bullion reserve compounding wealth.',
    baseCost: 95000,
    costGrowth: 1.5,
    baseGain: 3800,
    maxLevel: 150,
    tierLabel: 'Passive 5',
  },
  {
    id: 'mps_reserve',
    kind: 'mps',
    name: 'Sky Treasury',
    description: 'A global reserve network minting nonstop.',
    baseCost: 1800000,
    costGrowth: 1.54,
    baseGain: 32000,
    maxLevel: 150,
    tierLabel: 'Passive 6',
  },
];

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'clicks_10',
    title: 'First Spark',
    description: 'Click the coin 10 times.',
    rewardCash: 0.25,
    requirementType: 'totalClicks',
    targetValue: 10,
  },
  {
    id: 'clicks_100',
    title: 'Steady Hands',
    description: 'Click the coin 100 times.',
    rewardCash: 5,
    requirementType: 'totalClicks',
    targetValue: 100,
  },
  {
    id: 'clicks_1000',
    title: 'Mint Rhythm',
    description: 'Click the coin 1,000 times.',
    rewardCash: 150,
    requirementType: 'totalClicks',
    targetValue: 1000,
  },
  {
    id: 'earn_10',
    title: 'First Tenner',
    description: 'Earn $10 in lifetime wealth.',
    rewardCash: 2,
    requirementType: 'lifetimeEarnings',
    targetValue: 10,
  },
  {
    id: 'earn_1000',
    title: 'Grand Maker',
    description: 'Earn $1,000 in lifetime wealth.',
    rewardCash: 125,
    requirementType: 'lifetimeEarnings',
    targetValue: 1000,
  },
  {
    id: 'earn_100k',
    title: 'Vault Regular',
    description: 'Earn $100,000 in lifetime wealth.',
    rewardCash: 5000,
    requirementType: 'lifetimeEarnings',
    targetValue: 100_000,
  },
  {
    id: 'earn_1m',
    title: 'Millionaire',
    description: 'Reach $1,000,000 lifetime earnings.',
    rewardCash: 50_000,
    requirementType: 'lifetimeEarnings',
    targetValue: 1_000_000,
  },
  {
    id: 'earn_1b',
    title: 'Billionaire',
    description: 'Reach $1,000,000,000 lifetime earnings.',
    rewardCash: 5_000_000,
    requirementType: 'lifetimeEarnings',
    targetValue: 1_000_000_000,
  },
  {
    id: 'coins_3',
    title: 'Starter Collector',
    description: 'Own 3 different coins.',
    rewardCash: 25,
    requirementType: 'coinsOwned',
    targetValue: 3,
  },
  {
    id: 'coins_6',
    title: 'Treasury Curator',
    description: 'Own 6 different coins.',
    rewardCash: 5000,
    requirementType: 'coinsOwned',
    targetValue: 6,
  },
  {
    id: 'coins_9',
    title: 'Complete Mint',
    description: 'Unlock all 9 collectible coins.',
    rewardCash: 2_500_000,
    requirementType: 'coinsOwned',
    targetValue: 9,
  },
  {
    id: 'upgrades_15',
    title: 'Shop Regular',
    description: 'Purchase 15 total upgrade levels.',
    rewardCash: 100,
    requirementType: 'totalUpgradeLevels',
    targetValue: 15,
  },
  {
    id: 'mps_50',
    title: 'Passive Stream',
    description: 'Reach $50/sec base passive income.',
    rewardCash: 500,
    requirementType: 'mpsBase',
    targetValue: 50,
  },
  {
    id: 'streak_3',
    title: 'Three-Day Streak',
    description: 'Claim 3 daily rewards in a row.',
    rewardCash: 250,
    requirementType: 'loginStreak',
    targetValue: 3,
  },
  {
    id: 'rebirth_1',
    title: 'Fresh Ascent',
    description: 'Perform your first Rebirth.',
    rewardCash: 1000,
    requirementType: 'rebirthCount',
    targetValue: 1,
  },
];

export const DAILY_REWARDS: DailyRewardDefinition[] = [
  { day: 1, rewardCash: 5, label: 'Day 1' },
  { day: 2, rewardCash: 15, label: 'Day 2' },
  { day: 3, rewardCash: 45, label: 'Day 3' },
  { day: 4, rewardCash: 120, label: 'Day 4' },
  { day: 5, rewardCash: 350, label: 'Day 5' },
  { day: 6, rewardCash: 1000, label: 'Day 6' },
  { day: 7, rewardCash: 5000, label: 'Day 7', bonusMultiplierNote: 'Jackpot' },
];

export function getCoinById(id: string): CoinDefinition {
  return COINS.find((c) => c.id === id) ?? COINS[0];
}

export function getUpgradeById(id: string): UpgradeDefinition | undefined {
  return UPGRADES.find((u) => u.id === id);
}

export function getUpgradeCost(upgrade: UpgradeDefinition, currentLevel: number): number {
  const safeLevel = Math.max(0, Math.floor(currentLevel));
  const raw = upgrade.baseCost * Math.pow(upgrade.costGrowth, safeLevel);
  if (raw < 10) return Math.round(raw * 100) / 100;
  return Math.round(raw);
}

export function getBulkUpgradeCost(
  upgrade: UpgradeDefinition,
  currentLevel: number,
  quantity: number
): number {
  let total = 0;
  const maxAdd = Math.max(0, upgrade.maxLevel - currentLevel);
  const count = Math.min(quantity, maxAdd);
  for (let i = 0; i < count; i += 1) {
    total += getUpgradeCost(upgrade, currentLevel + i);
  }
  return Math.round(total * 100) / 100;
}

export function isMaxRebirthLevel(
  rebirthCount: number,
  maxLevel: number = MAX_REBIRTH_LEVEL
): boolean {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  return safe >= maxLevel;
}

export function getNextRebirthTier(
  rebirthCount: number,
  maxLevel: number = MAX_REBIRTH_LEVEL
): RebirthTier | null {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  if (safe >= maxLevel) return null;
  return REBIRTH_TIERS[safe] ?? null;
}

export function getRebirthMultiplier(rebirthCount: number): number {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  const cappedLevel = Math.min(MAX_REBIRTH_LEVEL, safe);
  if (cappedLevel === 0) return 1;
  return REBIRTH_TIERS[cappedLevel - 1]?.multiplier ?? 1 + cappedLevel;
}

export function getNextRebirthThreshold(
  rebirthCount: number,
  maxLevel: number = MAX_REBIRTH_LEVEL
): number {
  const nextTier = getNextRebirthTier(rebirthCount, maxLevel);
  if (!nextTier) {
    const capIdx = Math.max(0, Math.min(REBIRTH_TIERS.length - 1, maxLevel - 1));
    return REBIRTH_TIERS[capIdx].requiredMoney;
  }
  return nextTier.requiredMoney;
}

export function getBaseClickPower(clickUpgradeLevels: Record<string, number>): number {
  let bonus = 0;
  for (const u of UPGRADES) {
    if (u.kind !== 'click') continue;
    const lvl = Math.max(0, Math.floor(clickUpgradeLevels[u.id] || 0));
    bonus += lvl * u.baseGain;
  }
  return Math.round((BASE_CLICK_VALUE + bonus) * 10000) / 10000;
}

export function getBaseMps(mpsUpgradeLevels: Record<string, number>): number {
  let total = 0;
  for (const u of UPGRADES) {
    if (u.kind !== 'mps') continue;
    const lvl = Math.max(0, Math.floor(mpsUpgradeLevels[u.id] || 0));
    total += lvl * u.baseGain;
  }
  return total;
}

export function getDoubleMoneyMultiplier(hasDoubleMoney?: boolean): number {
  return hasDoubleMoney === true ? 2 : 1;
}

export function getEffectiveClickValue(
  save: Pick<
    PlayerSaveData,
    'clickUpgradeLevels' | 'equippedCoinId' | 'rebirthCount' | 'hasDoubleMoney'
  >,
  eventMultiplier = 1,
  tempBoostMultiplier = 1
): number {
  const base = getBaseClickPower(save.clickUpgradeLevels);
  const coin = getCoinById(save.equippedCoinId);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const doubleMult = getDoubleMoneyMultiplier(save.hasDoubleMoney);
  const safeEventMult = Number.isFinite(eventMultiplier) && eventMultiplier > 0 ? eventMultiplier : 1;
  const safeTempMult =
    tempBoostMultiplier === 10
      ? 10
      : tempBoostMultiplier === 5
        ? 5
        : tempBoostMultiplier === 4
          ? 4
          : tempBoostMultiplier === 2
            ? 2
            : 1;
  return (
    Math.round(
      base * coin.multiplier * rebirthMult * doubleMult * safeEventMult * safeTempMult * 10000
    ) / 10000
  );
}

export function getEffectiveMps(
  save: Pick<
    PlayerSaveData,
    'mpsUpgradeLevels' | 'equippedCoinId' | 'rebirthCount' | 'hasDoubleMoney'
  >,
  eventMultiplier = 1,
  tempBoostMultiplier = 1
): number {
  const base = getBaseMps(save.mpsUpgradeLevels);
  const coin = getCoinById(save.equippedCoinId);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const doubleMult = getDoubleMoneyMultiplier(save.hasDoubleMoney);
  const safeEventMult = Number.isFinite(eventMultiplier) && eventMultiplier > 0 ? eventMultiplier : 1;
  const safeTempMult =
    tempBoostMultiplier === 10
      ? 10
      : tempBoostMultiplier === 5
        ? 5
        : tempBoostMultiplier === 4
          ? 4
          : tempBoostMultiplier === 2
            ? 2
            : 1;
  return (
    Math.round(
      base * coin.multiplier * rebirthMult * doubleMult * safeEventMult * safeTempMult * 10000
    ) / 10000
  );
}

export function getTotalUpgradeLevels(
  save: Pick<PlayerSaveData, 'clickUpgradeLevels' | 'mpsUpgradeLevels'>
): number {
  let count = 0;
  for (const v of Object.values(save.clickUpgradeLevels)) count += Math.max(0, Math.floor(v || 0));
  for (const v of Object.values(save.mpsUpgradeLevels)) count += Math.max(0, Math.floor(v || 0));
  return count;
}

export function getAchievementProgress(
  achievement: AchievementDefinition,
  save: PlayerSaveData
): number {
  switch (achievement.requirementType) {
    case 'totalClicks':
      return save.totalClicks;
    case 'lifetimeEarnings':
      return save.lifetimeEarnings;
    case 'coinsOwned':
      return save.ownedCoinIds.length;
    case 'totalUpgradeLevels':
      return getTotalUpgradeLevels(save);
    case 'mpsBase':
      return getBaseMps(save.mpsUpgradeLevels);
    case 'rebirthCount':
      return save.rebirthCount;
    case 'loginStreak':
      return save.loginStreak;
  }
}

export function getScaledDailyReward(
  dayIndex: number,
  rebirthCount: number,
  dailyRewardMultiplier = 1
): number {
  const safeDay = Math.max(0, Math.min(DAILY_REWARDS.length - 1, dayIndex));
  const base = DAILY_REWARDS[safeDay].rewardCash;
  const safeDailyMult =
    Number.isFinite(dailyRewardMultiplier) && dailyRewardMultiplier > 0 ? dailyRewardMultiplier : 1;
  return Math.round(base * getRebirthMultiplier(rebirthCount) * safeDailyMult * 100) / 100;
}

export function createInitialSave(ownerId: string, username: string): PlayerSaveData {
  const now = Date.now();
  return {
    ownerId,
    username,
    balance: 0,
    lifetimeEarnings: 0,
    maxLifetimeEarnings: 0,
    runEarnings: 0,
    totalClicks: 0,
    clickUpgradeLevels: {},
    mpsUpgradeLevels: {},
    ownedCoinIds: ['bronze_starter'],
    equippedCoinId: 'bronze_starter',
    claimedAchievementIds: [],
    rebirthCount: 0,
    loginStreak: 0,
    lastDailyClaimDate: '',
    isVerifiedOwner: false,
    hasDoubleMoney: false,
    premiumPurchases: [],
    lastSavedAtMs: now,
    createdAtMs: now,
  };
}

/**
 * Computes conservative server-side upper bound for earnings between two save checkpoints.
 * Assumes max 28 human+turbo clicks/sec plus full passive MPS, with generous buffer for
 * claimed achievements, daily rewards, active events, and rounding jitter.
 */
export function computeMaxPlausibleEarningsDelta(
  previous: Pick<
    PlayerSaveData,
    'clickUpgradeLevels' | 'mpsUpgradeLevels' | 'equippedCoinId' | 'rebirthCount' | 'ownedCoinIds' | 'hasDoubleMoney'
  >,
  next: Pick<
    PlayerSaveData,
    'clickUpgradeLevels' | 'mpsUpgradeLevels' | 'equippedCoinId' | 'rebirthCount' | 'ownedCoinIds' | 'hasDoubleMoney'
  >,
  elapsedSeconds: number
): number {
  const safeElapsed = Math.max(1, Math.min(MAX_OFFLINE_SECONDS, elapsedSeconds));
  // Allow up to 10x admin event multiplier plus 10x temporary Part 2 wheel boost headroom
  const eventHeadroom = 10;
  const tempBoostHeadroom = 10;
  const bestClick = Math.max(
    getEffectiveClickValue(previous, eventHeadroom, tempBoostHeadroom),
    getEffectiveClickValue(next, eventHeadroom, tempBoostHeadroom)
  );
  const bestMps = Math.max(
    getEffectiveMps(previous, eventHeadroom, tempBoostHeadroom),
    getEffectiveMps(next, eventHeadroom, tempBoostHeadroom)
  );
  const maxActiveClicks = Math.min(safeElapsed, 600) * 28;
  const clickIncome = maxActiveClicks * bestClick;
  const passiveIncome = safeElapsed * bestMps;
  const achievementAllowance = ACHIEVEMENTS.reduce((sum, a) => sum + a.rewardCash, 0);
  const dailyAllowance =
    DAILY_REWARDS[DAILY_REWARDS.length - 1].rewardCash *
    getRebirthMultiplier(next.rebirthCount) *
    10;

  return Math.max(25, (clickIncome + passiveIncome) * 1.5 + achievementAllowance + dailyAllowance);
}
