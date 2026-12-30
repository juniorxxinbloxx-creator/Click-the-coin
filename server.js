// server.ts
import crypto2 from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import express from "express";

// src/game/economy.ts
var BASE_CLICK_VALUE = 0.01;
var MAX_OFFLINE_SECONDS = 8 * 60 * 60;
var PART1_MAX_REBIRTH_LEVEL = 10;
var MAX_REBIRTH_LEVEL = 15;
var REBIRTH_TIERS = [
  { level: 1, requiredMoney: 1e4, multiplier: 2 },
  { level: 2, requiredMoney: 1e5, multiplier: 3 },
  { level: 3, requiredMoney: 1e6, multiplier: 4 },
  { level: 4, requiredMoney: 1e7, multiplier: 5 },
  { level: 5, requiredMoney: 1e8, multiplier: 6 },
  { level: 6, requiredMoney: 1e9, multiplier: 7 },
  { level: 7, requiredMoney: 1e10, multiplier: 8 },
  { level: 8, requiredMoney: 1e11, multiplier: 9 },
  { level: 9, requiredMoney: 1e12, multiplier: 10 },
  { level: 10, requiredMoney: 1e13, multiplier: 11 },
  { level: 11, requiredMoney: 1e14, multiplier: 12 },
  { level: 12, requiredMoney: 1e15, multiplier: 13 },
  { level: 13, requiredMoney: 1e16, multiplier: 14 },
  { level: 14, requiredMoney: 1e17, multiplier: 15 },
  { level: 15, requiredMoney: 1e18, multiplier: 16 }
];
function getMaxRebirthLevelForTime(part2Released) {
  return part2Released ? MAX_REBIRTH_LEVEL : PART1_MAX_REBIRTH_LEVEL;
}
var COINS = [
  {
    id: "bronze_starter",
    name: "Copper Penny",
    category: "Bronze",
    multiplier: 1,
    price: 0,
    description: "Your classic starter coin. Simple, warm, and ready to mint your fortune.",
    rimGradient: "linear-gradient(135deg, #D99B66 0%, #8C4E27 55%, #C97D45 100%)",
    glowColor: "rgba(191, 118, 63, 0.28)",
    accentColor: "#A15A2A",
    animationStyle: "warm"
  },
  {
    id: "bronze_crest",
    name: "Antique Bronze",
    category: "Bronze",
    multiplier: 1.5,
    price: 15,
    description: "An engraved heritage medallion polished to a bright honey-bronze gleam.",
    rimGradient: "linear-gradient(135deg, #E6B17A 0%, #7A441F 52%, #D49458 100%)",
    glowColor: "rgba(180, 108, 48, 0.34)",
    accentColor: "#8B4D1E",
    animationStyle: "warm"
  },
  {
    id: "silver_crown",
    name: "Sterling Crown",
    category: "Silver",
    multiplier: 2.5,
    price: 120,
    description: "Struck from brushed sterling silver with a raised royal crest.",
    imageUrl: "./src/assets/images/coin_silver_1798441891524.jpg",
    imageScale: 1.14,
    rimGradient: "linear-gradient(135deg, #E2E8F0 0%, #64748B 50%, #F1F5F9 100%)",
    glowColor: "rgba(100, 116, 139, 0.28)",
    accentColor: "#475569",
    animationStyle: "sheen"
  },
  {
    id: "gold_sovereign",
    name: "Gold Sovereign",
    category: "Gold",
    multiplier: 5,
    price: 1200,
    description: "Pure 24-karat sovereign minted with an eight-point sunburst emblem.",
    imageUrl: "./src/assets/images/coin_gold_1798441890709.jpg",
    imageScale: 1.22,
    rimGradient: "linear-gradient(135deg, #FDE68A 0%, #B45309 50%, #F59E0B 100%)",
    glowColor: "rgba(217, 155, 30, 0.38)",
    accentColor: "#B45309",
    animationStyle: "pulse"
  },
  {
    id: "gold_imperial",
    name: "Imperial Gold",
    category: "Gold",
    multiplier: 10,
    price: 9500,
    description: "Fluted dual-tone gold framed with laurel engraving for rapid coin runs.",
    rimGradient: "linear-gradient(135deg, #FEF08A 0%, #A16207 48%, #FBBF24 100%)",
    glowColor: "rgba(234, 179, 8, 0.42)",
    accentColor: "#92400E",
    animationStyle: "pulse"
  },
  {
    id: "platinum_prism",
    name: "Platinum Prism",
    category: "Platinum",
    multiplier: 25,
    price: 65e3,
    description: "Precision beveled icy platinum bearing a luminous hexagonal core.",
    imageUrl: "./src/assets/images/coin_platinum_1798441892280.jpg",
    imageScale: 1.17,
    rimGradient: "linear-gradient(135deg, #F1F5F9 0%, #475569 50%, #CBD5E1 100%)",
    glowColor: "rgba(71, 108, 148, 0.34)",
    accentColor: "#334155",
    animationStyle: "sheen"
  },
  {
    id: "diamond_star",
    name: "Diamond Star",
    category: "Diamond",
    multiplier: 60,
    price: 45e4,
    description: "White-gold bezel inlaid with a brilliant faceted sky-blue diamond.",
    imageUrl: "./src/assets/images/coin_diamond_1798441893179.jpg",
    imageScale: 1.2,
    rimGradient: "linear-gradient(135deg, #E0F2FE 0%, #0284C7 50%, #BAE6FD 100%)",
    glowColor: "rgba(14, 165, 233, 0.36)",
    accentColor: "#0369A1",
    animationStyle: "prism"
  },
  {
    id: "emerald_relic",
    name: "Emerald Relic",
    category: "Emerald",
    multiplier: 150,
    price: 35e5,
    description: "Antique gold laurel coin holding a vivid cut jade-emerald centerpiece.",
    imageUrl: "./src/assets/images/coin_emerald_1798441893534.jpg",
    imageScale: 1.2,
    rimGradient: "linear-gradient(135deg, #A7F3D0 0%, #047857 48%, #FBBF24 100%)",
    glowColor: "rgba(16, 185, 129, 0.36)",
    accentColor: "#047857",
    animationStyle: "emerald"
  },
  {
    id: "legendary_aurora",
    name: "Celestial Legendary",
    category: "Legendary",
    multiplier: 500,
    price: 25e6,
    description: "Sculpted rose-gold sunburst with an iridescent aurora star core.",
    imageUrl: "./src/assets/images/coin_legendary_1798441893051.jpg",
    imageScale: 1.2,
    rimGradient: "linear-gradient(135deg, #FDE68A 0%, #F472B6 35%, #38BDF8 68%, #34D399 100%)",
    glowColor: "rgba(245, 158, 11, 0.44)",
    accentColor: "#B45309",
    animationStyle: "legendary"
  },
  {
    id: "admin_coin",
    name: "Admin Coin",
    category: "Premium",
    multiplier: 1e3,
    price: 0,
    usdPrice: 10,
    isPremium: true,
    description: "Brushed obsidian titanium medallion pulsing with royal sapphire runes and a shield-star crest.",
    imageUrl: "./src/assets/images/coin_admin_1798451320010.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #60A5FA 0%, #1E3A8A 48%, #F59E0B 100%)",
    glowColor: "rgba(37, 99, 235, 0.45)",
    accentColor: "#1D4ED8",
    animationStyle: "admin"
  },
  {
    id: "owner_coin",
    name: "Owner Coin",
    category: "Premium",
    multiplier: 1e4,
    price: 0,
    usdPrice: 15,
    isPremium: true,
    description: "Supreme 24-karat sunburst crown inlaid with sapphire and diamond facets crafted exclusively for owners.",
    imageUrl: "./src/assets/images/coin_owner_1798451321117.jpg",
    imageScale: 1.28,
    rimGradient: "linear-gradient(135deg, #FEF08A 0%, #D99B1E 35%, #2563EB 72%, #FDE68A 100%)",
    glowColor: "rgba(217, 155, 30, 0.56)",
    accentColor: "#92400E",
    animationStyle: "owner"
  },
  // New Year's Fireworks Festival Event Coins (7 shop coins + 1 wheel-exclusive coin)
  {
    id: "sparkler_coin",
    name: "Sparkler Coin",
    category: "Event",
    multiplier: 50,
    price: 0,
    fireworksPrice: 500,
    isEvent: true,
    eventSource: "shop",
    description: "Golden handheld sparkler blazing with dancing amber-gold sparks to ring in the New Year.",
    rimGradient: "linear-gradient(135deg, #FEF08A 0%, #D97706 50%, #FDE68A 100%)",
    glowColor: "rgba(251, 191, 36, 0.42)",
    accentColor: "#D97706",
    animationStyle: "firework"
  },
  {
    id: "rocket_coin",
    name: "Rocket Coin",
    category: "Event",
    multiplier: 100,
    price: 0,
    fireworksPrice: 1e3,
    isEvent: true,
    eventSource: "shop",
    description: "Crimson festival rocket blasting skyward on twin plumes of molten golden flame.",
    imageUrl: "./src/assets/images/coin_rocket_1798537107207.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #FCA5A5 0%, #B91C1C 45%, #F59E0B 100%)",
    glowColor: "rgba(239, 68, 68, 0.42)",
    accentColor: "#DC2626",
    animationStyle: "firework"
  },
  {
    id: "firecracker_coin",
    name: "Firecracker Coin",
    category: "Event",
    multiplier: 200,
    price: 0,
    fireworksPrice: 2500,
    isEvent: true,
    eventSource: "shop",
    description: "Traditional red-and-gold festival firecracker bursting with crackling midnight shimmer.",
    rimGradient: "linear-gradient(135deg, #FDE047 0%, #DC2626 52%, #991B1B 100%)",
    glowColor: "rgba(245, 158, 11, 0.44)",
    accentColor: "#B91C1C",
    animationStyle: "firework"
  },
  {
    id: "gorilla_bomb_coin",
    name: "Gorilla Bomb Coin",
    category: "Event",
    multiplier: 350,
    price: 0,
    fireworksPrice: 5e3,
    isEvent: true,
    eventSource: "shop",
    description: "Heavy antique gold medallion forged with a roaring golden gorilla and blast shockwave rays.",
    imageUrl: "./src/assets/images/coin_gorilla_bomb_1798537106130.jpg",
    imageScale: 1.26,
    rimGradient: "linear-gradient(135deg, #FDE68A 0%, #92400E 52%, #F59E0B 100%)",
    glowColor: "rgba(217, 119, 6, 0.46)",
    accentColor: "#B45309",
    animationStyle: "firework"
  },
  {
    id: "comet_coin",
    name: "Comet Coin",
    category: "Event",
    multiplier: 500,
    price: 0,
    fireworksPrice: 1e4,
    isEvent: true,
    eventSource: "shop",
    description: "Luminous blue and violet comet streaking gracefully across a starry midnight sky.",
    rimGradient: "linear-gradient(135deg, #93C5FD 0%, #4F46E5 50%, #C084FC 100%)",
    glowColor: "rgba(99, 102, 241, 0.48)",
    accentColor: "#4F46E5",
    animationStyle: "galaxy"
  },
  {
    id: "firework_coin",
    name: "Firework Coin",
    category: "Event",
    multiplier: 750,
    price: 0,
    isEvent: true,
    eventSource: "wheel",
    description: "Exclusive New Year\u2019s Wheel treasure inlaid with radiant gold, white, and violet starburst enamel.",
    imageUrl: "./src/assets/images/coin_firework_1798537105729.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #FDE68A 0%, #3B82F6 48%, #9333EA 100%)",
    glowColor: "rgba(147, 51, 234, 0.48)",
    accentColor: "#7E22CE",
    animationStyle: "firework"
  },
  {
    id: "supernova_coin",
    name: "Supernova Coin",
    category: "Event",
    multiplier: 1e3,
    price: 0,
    fireworksPrice: 25e3,
    isEvent: true,
    eventSource: "shop",
    description: "Radiant 24-karat exploding star radiating luminous golden supernova beams in every direction.",
    imageUrl: "./src/assets/images/coin_supernova_1798537105688.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #FFFBEB 0%, #F59E0B 48%, #B45309 100%)",
    glowColor: "rgba(245, 158, 11, 0.54)",
    accentColor: "#D97706",
    animationStyle: "firework"
  },
  {
    id: "galaxy_blast_coin",
    name: "Galaxy Blast Coin",
    category: "Event",
    multiplier: 2500,
    price: 0,
    fireworksPrice: 75e3,
    isEvent: true,
    eventSource: "both",
    description: "Mythic deep-purple and royal-blue spiral galaxy bursting with cosmic golden energy. Shop or 0.5% Wheel jackpot.",
    imageUrl: "./src/assets/images/coin_galaxy_blast_1798537105673.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #C084FC 0%, #2563EB 45%, #FDE68A 100%)",
    glowColor: "rgba(124, 58, 237, 0.58)",
    accentColor: "#6D28D9",
    animationStyle: "galaxy"
  },
  {
    id: "coin_2027_movies",
    name: "2027 Movies Coin",
    category: "Event",
    multiplier: 2750,
    price: 0,
    isEvent: true,
    eventSource: "wheel",
    part2Only: true,
    description: "New Year Part 2 limited edition coin stamped with a golden cinema clapperboard, starry spotlight rays, and 2,750\xD7 earnings.",
    imageUrl: "./src/assets/images/coin_2027_movies_1798568663207.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #60A5FA 0%, #4F46E5 45%, #FDE047 100%)",
    glowColor: "rgba(59, 130, 246, 0.58)",
    accentColor: "#3B82F6",
    animationStyle: "coin_2027_movies"
  },
  {
    id: "coin_2027",
    name: "2027 Coin",
    category: "Event",
    multiplier: 5e3,
    price: 0,
    isEvent: true,
    eventSource: "wheel",
    part2Only: true,
    description: "Ultra-rare New Year Part 2 centerpiece minted in 24k gold with 2027 fireworks relief and a cosmic 5,000\xD7 multiplier.",
    imageUrl: "./src/assets/images/coin_2027_1798568662400.jpg",
    imageScale: 1.24,
    rimGradient: "linear-gradient(135deg, #FEF08A 0%, #F59E0B 45%, #9333EA 100%)",
    glowColor: "rgba(250, 204, 21, 0.65)",
    accentColor: "#F59E0B",
    animationStyle: "coin_2027"
  }
];
var REGULAR_COINS = COINS.filter((c) => !c.isPremium && !c.isEvent);
var EVENT_COINS = COINS.filter((c) => c.isEvent);
var EVENT_SHOP_COINS = COINS.filter(
  (c) => c.isEvent && (c.eventSource === "shop" || c.eventSource === "both")
);
var EVENT_COIN_IDS = new Set(EVENT_COINS.map((c) => c.id));
var PREMIUM_COIN_IDS = new Set(
  COINS.filter((c) => c.isPremium).map((c) => c.id)
);
var PREMIUM_PRODUCTS = [
  {
    id: "x2_money",
    name: "x2 Money",
    priceUsd: 1,
    priceLabel: "$1.00 USD",
    tagline: "Permanent Double Income Pass",
    description: "Doubles all money earned from both active clicking and passive Money Per Second upgrades forever.",
    effectLabel: "2\xD7 All Earnings",
    badgeLabel: "Permanent Pass",
    accentColor: "#047857",
    surfaceGradient: "linear-gradient(135deg, #ECFDF5 0%, #FFFFFF 65%, #FFFBF0 100%)",
    highlights: [
      "Applies to clicking income",
      "Applies to passive MPS income",
      "Stacks with coins & rebirths",
      "Permanent one-time unlock"
    ]
  },
  {
    id: "admin_coin",
    name: "Admin Coin",
    priceUsd: 10,
    priceLabel: "$10.00 USD",
    tagline: "Elite Sapphire Shield Medallion",
    description: "Unlocks the exclusive Admin Coin featuring a titanium-and-sapphire rune bezel with animated aura effects.",
    effectLabel: "1,000\xD7 Coin Multiplier",
    coinId: "admin_coin",
    badgeLabel: "Premium Coin",
    accentColor: "#1D4ED8",
    surfaceGradient: "linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 60%, #F8FAFC 100%)",
    highlights: [
      "1,000\xD7 income multiplier",
      "Unique obsidian & sapphire design",
      "Animated rune halo & sheen",
      "Permanent ownership once verified"
    ]
  },
  {
    id: "owner_coin",
    name: "Owner Coin",
    priceUsd: 15,
    priceLabel: "$15.00 USD",
    tagline: "Mythic Royal Crown Edition",
    description: "Unlocks the supreme Owner Coin sculpted in 24-karat gold sunburst with sapphire and white diamond inlays.",
    effectLabel: "10,000\xD7 Coin Multiplier",
    coinId: "owner_coin",
    badgeLabel: "Ultimate Edition",
    accentColor: "#92400E",
    surfaceGradient: "linear-gradient(135deg, #FFF7D6 0%, #FFFFFF 55%, #EFF6FF 100%)",
    highlights: [
      "10,000\xD7 income multiplier",
      "Exclusive royal crown artwork",
      "Dual-orbit mythic gold animations",
      "Permanent ownership once verified"
    ]
  }
];
var UPGRADES = [
  // Click Multiplier upgrades
  {
    id: "click_polish",
    kind: "click",
    name: "Coin Polish",
    description: "Adds +$0.10 base value per level on every tap.",
    baseCost: 0.5,
    costGrowth: 1.52,
    baseGain: 0.1,
    maxLevel: 100,
    tierLabel: "Tier 1"
  },
  {
    id: "click_glove",
    kind: "click",
    name: "Velvet Gloves",
    description: "Sharper coin strikes that yield larger rewards.",
    baseCost: 12,
    costGrowth: 1.58,
    baseGain: 0.25,
    maxLevel: 100,
    tierLabel: "Tier 2"
  },
  {
    id: "click_press",
    kind: "click",
    name: "Gold Stamp",
    description: "Adds heavy embossed value to every single click.",
    baseCost: 140,
    costGrowth: 1.6,
    baseGain: 1.5,
    maxLevel: 100,
    tierLabel: "Tier 3"
  },
  {
    id: "click_die",
    kind: "click",
    name: "Precision Die",
    description: "Industrial mint strike for massive manual taps.",
    baseCost: 2200,
    costGrowth: 1.62,
    baseGain: 12,
    maxLevel: 100,
    tierLabel: "Tier 4"
  },
  {
    id: "click_anvil",
    kind: "click",
    name: "Royal Hammer",
    description: "Forges sovereign-grade coins on every click.",
    baseCost: 48e3,
    costGrowth: 1.65,
    baseGain: 110,
    maxLevel: 100,
    tierLabel: "Tier 5"
  },
  // Money Per Second upgrades
  {
    id: "mps_piggy",
    kind: "mps",
    name: "Piggy Bank",
    description: "Collects loose change automatically every second.",
    baseCost: 4,
    costGrowth: 1.38,
    baseGain: 0.5,
    maxLevel: 150,
    tierLabel: "Passive 1"
  },
  {
    id: "mps_jar",
    kind: "mps",
    name: "Tip Jar",
    description: "A bustling jar filling steadily in the background.",
    baseCost: 45,
    costGrowth: 1.42,
    baseGain: 4.5,
    maxLevel: 150,
    tierLabel: "Passive 2"
  },
  {
    id: "mps_arcade",
    kind: "mps",
    name: "Coin Arcade",
    description: "Classic arcade cabinets spinning steady income.",
    baseCost: 480,
    costGrowth: 1.45,
    baseGain: 45,
    maxLevel: 150,
    tierLabel: "Passive 3"
  },
  {
    id: "mps_mint",
    kind: "mps",
    name: "Mini Mint",
    description: "Continuous coin presses running around the clock.",
    baseCost: 6500,
    costGrowth: 1.48,
    baseGain: 420,
    maxLevel: 150,
    tierLabel: "Passive 4"
  },
  {
    id: "mps_vault",
    kind: "mps",
    name: "Grand Vault",
    description: "Interest-bearing bullion reserve compounding wealth.",
    baseCost: 95e3,
    costGrowth: 1.5,
    baseGain: 3800,
    maxLevel: 150,
    tierLabel: "Passive 5"
  },
  {
    id: "mps_reserve",
    kind: "mps",
    name: "Sky Treasury",
    description: "A global reserve network minting nonstop.",
    baseCost: 18e5,
    costGrowth: 1.54,
    baseGain: 32e3,
    maxLevel: 150,
    tierLabel: "Passive 6"
  }
];
var ACHIEVEMENTS = [
  {
    id: "clicks_10",
    title: "First Spark",
    description: "Click the coin 10 times.",
    rewardCash: 0.25,
    requirementType: "totalClicks",
    targetValue: 10
  },
  {
    id: "clicks_100",
    title: "Steady Hands",
    description: "Click the coin 100 times.",
    rewardCash: 5,
    requirementType: "totalClicks",
    targetValue: 100
  },
  {
    id: "clicks_1000",
    title: "Mint Rhythm",
    description: "Click the coin 1,000 times.",
    rewardCash: 150,
    requirementType: "totalClicks",
    targetValue: 1e3
  },
  {
    id: "earn_10",
    title: "First Tenner",
    description: "Earn $10 in lifetime wealth.",
    rewardCash: 2,
    requirementType: "lifetimeEarnings",
    targetValue: 10
  },
  {
    id: "earn_1000",
    title: "Grand Maker",
    description: "Earn $1,000 in lifetime wealth.",
    rewardCash: 125,
    requirementType: "lifetimeEarnings",
    targetValue: 1e3
  },
  {
    id: "earn_100k",
    title: "Vault Regular",
    description: "Earn $100,000 in lifetime wealth.",
    rewardCash: 5e3,
    requirementType: "lifetimeEarnings",
    targetValue: 1e5
  },
  {
    id: "earn_1m",
    title: "Millionaire",
    description: "Reach $1,000,000 lifetime earnings.",
    rewardCash: 5e4,
    requirementType: "lifetimeEarnings",
    targetValue: 1e6
  },
  {
    id: "earn_1b",
    title: "Billionaire",
    description: "Reach $1,000,000,000 lifetime earnings.",
    rewardCash: 5e6,
    requirementType: "lifetimeEarnings",
    targetValue: 1e9
  },
  {
    id: "coins_3",
    title: "Starter Collector",
    description: "Own 3 different coins.",
    rewardCash: 25,
    requirementType: "coinsOwned",
    targetValue: 3
  },
  {
    id: "coins_6",
    title: "Treasury Curator",
    description: "Own 6 different coins.",
    rewardCash: 5e3,
    requirementType: "coinsOwned",
    targetValue: 6
  },
  {
    id: "coins_9",
    title: "Complete Mint",
    description: "Unlock all 9 collectible coins.",
    rewardCash: 25e5,
    requirementType: "coinsOwned",
    targetValue: 9
  },
  {
    id: "upgrades_15",
    title: "Shop Regular",
    description: "Purchase 15 total upgrade levels.",
    rewardCash: 100,
    requirementType: "totalUpgradeLevels",
    targetValue: 15
  },
  {
    id: "mps_50",
    title: "Passive Stream",
    description: "Reach $50/sec base passive income.",
    rewardCash: 500,
    requirementType: "mpsBase",
    targetValue: 50
  },
  {
    id: "streak_3",
    title: "Three-Day Streak",
    description: "Claim 3 daily rewards in a row.",
    rewardCash: 250,
    requirementType: "loginStreak",
    targetValue: 3
  },
  {
    id: "rebirth_1",
    title: "Fresh Ascent",
    description: "Perform your first Rebirth.",
    rewardCash: 1e3,
    requirementType: "rebirthCount",
    targetValue: 1
  }
];
var DAILY_REWARDS = [
  { day: 1, rewardCash: 5, label: "Day 1" },
  { day: 2, rewardCash: 15, label: "Day 2" },
  { day: 3, rewardCash: 45, label: "Day 3" },
  { day: 4, rewardCash: 120, label: "Day 4" },
  { day: 5, rewardCash: 350, label: "Day 5" },
  { day: 6, rewardCash: 1e3, label: "Day 6" },
  { day: 7, rewardCash: 5e3, label: "Day 7", bonusMultiplierNote: "Jackpot" }
];
function getCoinById(id) {
  return COINS.find((c) => c.id === id) ?? COINS[0];
}
function isMaxRebirthLevel(rebirthCount, maxLevel = MAX_REBIRTH_LEVEL) {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  return safe >= maxLevel;
}
function getNextRebirthTier(rebirthCount, maxLevel = MAX_REBIRTH_LEVEL) {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  if (safe >= maxLevel) return null;
  return REBIRTH_TIERS[safe] ?? null;
}
function getRebirthMultiplier(rebirthCount) {
  const safe = Math.max(0, Math.floor(Number.isFinite(rebirthCount) ? rebirthCount : 0));
  const cappedLevel = Math.min(MAX_REBIRTH_LEVEL, safe);
  if (cappedLevel === 0) return 1;
  return REBIRTH_TIERS[cappedLevel - 1]?.multiplier ?? 1 + cappedLevel;
}
function getNextRebirthThreshold(rebirthCount, maxLevel = MAX_REBIRTH_LEVEL) {
  const nextTier = getNextRebirthTier(rebirthCount, maxLevel);
  if (!nextTier) {
    const capIdx = Math.max(0, Math.min(REBIRTH_TIERS.length - 1, maxLevel - 1));
    return REBIRTH_TIERS[capIdx].requiredMoney;
  }
  return nextTier.requiredMoney;
}
function getBaseClickPower(clickUpgradeLevels) {
  let bonus = 0;
  for (const u of UPGRADES) {
    if (u.kind !== "click") continue;
    const lvl = Math.max(0, Math.floor(clickUpgradeLevels[u.id] || 0));
    bonus += lvl * u.baseGain;
  }
  return Math.round((BASE_CLICK_VALUE + bonus) * 1e4) / 1e4;
}
function getBaseMps(mpsUpgradeLevels) {
  let total = 0;
  for (const u of UPGRADES) {
    if (u.kind !== "mps") continue;
    const lvl = Math.max(0, Math.floor(mpsUpgradeLevels[u.id] || 0));
    total += lvl * u.baseGain;
  }
  return total;
}
function getDoubleMoneyMultiplier(hasDoubleMoney) {
  return hasDoubleMoney === true ? 2 : 1;
}
function getEffectiveClickValue(save, eventMultiplier = 1, tempBoostMultiplier = 1) {
  const base = getBaseClickPower(save.clickUpgradeLevels);
  const coin = getCoinById(save.equippedCoinId);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const doubleMult = getDoubleMoneyMultiplier(save.hasDoubleMoney);
  const safeEventMult = Number.isFinite(eventMultiplier) && eventMultiplier > 0 ? eventMultiplier : 1;
  const safeTempMult = tempBoostMultiplier === 10 ? 10 : tempBoostMultiplier === 5 ? 5 : tempBoostMultiplier === 4 ? 4 : tempBoostMultiplier === 2 ? 2 : 1;
  return Math.round(
    base * coin.multiplier * rebirthMult * doubleMult * safeEventMult * safeTempMult * 1e4
  ) / 1e4;
}
function getEffectiveMps(save, eventMultiplier = 1, tempBoostMultiplier = 1) {
  const base = getBaseMps(save.mpsUpgradeLevels);
  const coin = getCoinById(save.equippedCoinId);
  const rebirthMult = getRebirthMultiplier(save.rebirthCount);
  const doubleMult = getDoubleMoneyMultiplier(save.hasDoubleMoney);
  const safeEventMult = Number.isFinite(eventMultiplier) && eventMultiplier > 0 ? eventMultiplier : 1;
  const safeTempMult = tempBoostMultiplier === 10 ? 10 : tempBoostMultiplier === 5 ? 5 : tempBoostMultiplier === 4 ? 4 : tempBoostMultiplier === 2 ? 2 : 1;
  return Math.round(
    base * coin.multiplier * rebirthMult * doubleMult * safeEventMult * safeTempMult * 1e4
  ) / 1e4;
}
function computeMaxPlausibleEarningsDelta(previous, next, elapsedSeconds) {
  const safeElapsed = Math.max(1, Math.min(MAX_OFFLINE_SECONDS, elapsedSeconds));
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
  const dailyAllowance = DAILY_REWARDS[DAILY_REWARDS.length - 1].rewardCash * getRebirthMultiplier(next.rebirthCount) * 10;
  return Math.max(25, (clickIncome + passiveIncome) * 1.5 + achievementAllowance + dailyAllowance);
}

// src/game/newYearEvent.ts
var NEW_YEAR_EVENT_ID = "newYear2027";
var NEW_YEAR_EVENT_TITLE = "New Year's Fireworks Festival";
var CLICKS_PER_FIREWORKS_REWARD = 250;
var FIREWORKS_PER_CLICK_CYCLE = 500;
var NEW_YEAR_WHEEL_COST = 1e9;
var WHEEL_TOTAL_WEIGHT = 1e3;
var TEMP_BOOST_DURATION_MS = 10 * 60 * 1e3;
var TEMP_BOOST_MAX_STACKED_MS = 60 * 60 * 1e3;
var PART2_RELEASE_ISO = "2026-12-30T22:00:00.000Z";
var PART2_RELEASE_MS = Date.parse(PART2_RELEASE_ISO);
var PART2_TIMEZONE = "Africa/Gaborone";
var DEFAULT_NEW_YEAR_DEADLINE_ISO = "2027-01-06T07:59:59.000Z";
var DEFAULT_NEW_YEAR_TIMEZONE = "America/Los_Angeles";
var DEFAULT_NEW_YEAR_EVENT_CONFIG = {
  eventId: NEW_YEAR_EVENT_ID,
  title: NEW_YEAR_EVENT_TITLE,
  enabled: true,
  deadlineIso: DEFAULT_NEW_YEAR_DEADLINE_ISO,
  deadlineMs: Date.parse(DEFAULT_NEW_YEAR_DEADLINE_ISO),
  timezone: DEFAULT_NEW_YEAR_TIMEZONE,
  currencyExpirationPolicy: "preserve",
  part2ReleaseIso: PART2_RELEASE_ISO,
  part2ReleaseMs: PART2_RELEASE_MS,
  part2Timezone: PART2_TIMEZONE,
  updatedByUid: "",
  updatedByUsername: "",
  updatedAtMs: 0
};
var NEW_YEAR_WHEEL_REWARDS = [
  {
    id: "money_5m",
    label: "+$5,000,000",
    shortLabel: "+$5M",
    weight: 430,
    probabilityPercent: 43,
    color: "#1E3A8A",
    textColor: "#F8FAFC",
    kind: "money",
    moneyAmount: 5e6
  },
  {
    id: "coin_firework",
    label: "Firework Coin (750\xD7)",
    shortLabel: "Firework Coin",
    weight: 10,
    probabilityPercent: 1,
    color: "#7E22CE",
    textColor: "#FEF08A",
    kind: "coin",
    coinId: "firework_coin"
  },
  {
    id: "boost_x2_10m",
    label: "x2 Money (10 min)",
    shortLabel: "2\xD7 (10m)",
    weight: 85,
    probabilityPercent: 8.5,
    color: "#0369A1",
    textColor: "#F8FAFC",
    kind: "boost",
    boostMultiplier: 2,
    boostDurationMs: TEMP_BOOST_DURATION_MS
  },
  {
    id: "boost_x4_10m",
    label: "x4 Money (10 min)",
    shortLabel: "4\xD7 (10m)",
    weight: 40,
    probabilityPercent: 4,
    color: "#B45309",
    textColor: "#FFFBEB",
    kind: "boost",
    boostMultiplier: 4,
    boostDurationMs: TEMP_BOOST_DURATION_MS
  },
  {
    id: "fireworks_100",
    label: "+100 Fireworks",
    shortLabel: "+100 FW",
    weight: 340,
    probabilityPercent: 34,
    color: "#312E81",
    textColor: "#F8FAFC",
    kind: "fireworks",
    fireworksAmount: 100
  },
  {
    id: "fireworks_500",
    label: "+500 Fireworks",
    shortLabel: "+500 FW",
    weight: 90,
    probabilityPercent: 9,
    color: "#5B21B6",
    textColor: "#FEF08A",
    kind: "fireworks",
    fireworksAmount: 500
  },
  {
    id: "coin_galaxy_blast",
    label: "Galaxy Blast Coin (2,500\xD7)",
    shortLabel: "Galaxy Blast",
    weight: 5,
    probabilityPercent: 0.5,
    color: "#D97706",
    textColor: "#0F172A",
    kind: "coin",
    coinId: "galaxy_blast_coin"
  }
];
var NEW_YEAR_PART2_WHEEL_REWARDS = [
  {
    id: "coin_2027",
    label: "2027 Coin (5,000\xD7)",
    shortLabel: "2027 Coin",
    weight: 2,
    probabilityPercent: 0.2,
    color: "#F59E0B",
    textColor: "#0F172A",
    kind: "coin",
    coinId: "coin_2027"
  },
  {
    id: "money_100b",
    label: "+$100B",
    shortLabel: "+$100B",
    weight: 650,
    probabilityPercent: 65,
    color: "#1E3A8A",
    textColor: "#F8FAFC",
    kind: "money",
    moneyAmount: 1e11
  },
  {
    id: "boost_x10_10m",
    label: "x10 Money (10 min)",
    shortLabel: "10\xD7 (10m)",
    weight: 10,
    probabilityPercent: 1,
    color: "#9333EA",
    textColor: "#FEF08A",
    kind: "boost",
    boostMultiplier: 10,
    boostDurationMs: TEMP_BOOST_DURATION_MS
  },
  {
    id: "boost_x5_10m",
    label: "x5 Money (10 min)",
    shortLabel: "5\xD7 (10m)",
    weight: 50,
    probabilityPercent: 5,
    color: "#0284C7",
    textColor: "#F8FAFC",
    kind: "boost",
    boostMultiplier: 5,
    boostDurationMs: TEMP_BOOST_DURATION_MS
  },
  {
    id: "fireworks_1000",
    label: "+1,000 Fireworks",
    shortLabel: "+1,000 FW",
    weight: 233,
    probabilityPercent: 23.3,
    color: "#312E81",
    textColor: "#F8FAFC",
    kind: "fireworks",
    fireworksAmount: 1e3
  },
  {
    id: "coin_2027_movies",
    label: "2027 Movies Coin (2,750\xD7)",
    shortLabel: "2027 Movies",
    weight: 5,
    probabilityPercent: 0.5,
    color: "#4F46E5",
    textColor: "#FEF08A",
    kind: "coin",
    coinId: "coin_2027_movies"
  },
  {
    id: "fireworks_10000",
    label: "+10,000 Fireworks",
    shortLabel: "+10,000 FW",
    weight: 50,
    probabilityPercent: 5,
    color: "#6D28D9",
    textColor: "#FEF08A",
    kind: "fireworks",
    fireworksAmount: 1e4
  }
];
var ALL_WHEEL_REWARDS = [
  ...NEW_YEAR_WHEEL_REWARDS,
  ...NEW_YEAR_PART2_WHEEL_REWARDS
];
function isNewYearPart2Released(nowMs) {
  return Number.isFinite(nowMs) && nowMs >= PART2_RELEASE_MS;
}
function getPart2CountdownMs(nowMs) {
  if (!Number.isFinite(nowMs)) return Math.max(0, PART2_RELEASE_MS);
  return Math.max(0, PART2_RELEASE_MS - nowMs);
}
function getActiveWheelRewards(nowMs) {
  return isNewYearPart2Released(nowMs) ? NEW_YEAR_PART2_WHEEL_REWARDS : NEW_YEAR_WHEEL_REWARDS;
}
function selectWheelRewardFromRoll(roll, rewards = NEW_YEAR_WHEEL_REWARDS) {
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
function isNewYearEventLive(config, nowMs) {
  return Boolean(config.enabled) && Number.isFinite(config.deadlineMs) && nowMs < config.deadlineMs;
}
function createInitialEventProgress(userId, username) {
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
    updatedAtMs: Date.now()
  };
}
function normalizeTempBoostMultiplier(value) {
  if (value === 10) return 10;
  if (value === 5) return 5;
  if (value === 4) return 4;
  if (value === 2) return 2;
  return 1;
}
function getActiveTempBoostMultiplier(eventProgress, serverNowMs) {
  if (!eventProgress) return 1;
  if (!Number.isFinite(eventProgress.activeBoostExpiresAtMs) || eventProgress.activeBoostExpiresAtMs <= serverNowMs) {
    return 1;
  }
  return normalizeTempBoostMultiplier(eventProgress.activeBoostMultiplier);
}
function computeNextTempBoostState(current, wonMultiplier, durationMs, nowMs) {
  const currentTier = normalizeTempBoostMultiplier(current.activeBoostMultiplier);
  const isCurrentActive = current.activeBoostExpiresAtMs > nowMs && currentTier > 1;
  if (!isCurrentActive) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: nowMs,
      activeBoostExpiresAtMs: nowMs + durationMs
    };
  }
  if (wonMultiplier > currentTier) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: nowMs,
      activeBoostExpiresAtMs: nowMs + durationMs
    };
  }
  if (wonMultiplier === currentTier) {
    return {
      activeBoostMultiplier: wonMultiplier,
      activeBoostStartedAtMs: current.activeBoostStartedAtMs || nowMs,
      activeBoostExpiresAtMs: Math.min(
        nowMs + TEMP_BOOST_MAX_STACKED_MS,
        current.activeBoostExpiresAtMs + durationMs
      )
    };
  }
  const activeHigherTier = currentTier === 10 ? 10 : currentTier === 5 ? 5 : currentTier === 4 ? 4 : 2;
  return {
    activeBoostMultiplier: activeHigherTier,
    activeBoostStartedAtMs: current.activeBoostStartedAtMs || nowMs,
    activeBoostExpiresAtMs: Math.min(
      nowMs + TEMP_BOOST_MAX_STACKED_MS,
      current.activeBoostExpiresAtMs
    )
  };
}

// server/payments/pata.ts
import crypto from "node:crypto";
var OFFICIAL_PATA_WIDGET_URL = "https://pay.pata.co.bw/widget.js";
function isConfiguredMerchantId(raw) {
  const cleaned = raw.trim();
  if (!cleaned || cleaned.length > 128) return false;
  const lower = cleaned.toLowerCase();
  if (lower === "your-merchant-id" || lower === "my_merchant_id" || lower === "placeholder" || lower === "changeme") {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(cleaned);
}
function isAllowedWidgetScriptUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && parsed.hostname === "pay.pata.co.bw";
  } catch {
    return false;
  }
}
var SERVER_PRODUCT_CATALOG = {
  x2_money: {
    id: "x2_money",
    code: "X2M",
    name: PREMIUM_PRODUCTS.find((p) => p.id === "x2_money")?.name || "x2 Money",
    amountUsd: 1,
    amountCents: 100,
    currency: "USD",
    tagline: "Permanent Double Income Pass",
    effectLabel: "2\xD7 All Earnings"
  },
  admin_coin: {
    id: "admin_coin",
    code: "ADM",
    name: PREMIUM_PRODUCTS.find((p) => p.id === "admin_coin")?.name || "Admin Coin",
    amountUsd: 10,
    amountCents: 1e3,
    currency: "USD",
    tagline: "Elite Sapphire Shield Medallion",
    effectLabel: "1,000\xD7 Coin Multiplier"
  },
  owner_coin: {
    id: "owner_coin",
    code: "OWN",
    name: PREMIUM_PRODUCTS.find((p) => p.id === "owner_coin")?.name || "Owner Coin",
    amountUsd: 15,
    amountCents: 1500,
    currency: "USD",
    tagline: "Mythic Royal Crown Edition",
    effectLabel: "10,000\xD7 Coin Multiplier"
  }
};
function readPataConfigFromEnv(env = process.env) {
  const widgetCandidate = (env.PATA_WIDGET_SCRIPT_URL || OFFICIAL_PATA_WIDGET_URL).trim();
  const widgetScriptUrl = isAllowedWidgetScriptUrl(widgetCandidate) ? widgetCandidate : OFFICIAL_PATA_WIDGET_URL;
  const apiBaseUrl = (env.PATA_API_BASE_URL || "").trim().replace(/\/+$/, "");
  const checkoutPath = (env.PATA_CHECKOUT_PATH || "").trim();
  const verifyPath = (env.PATA_VERIFY_PATH || "").trim();
  const merchantId = (env.PATA_MERCHANT_ID || "").trim();
  const apiKey = (env.PATA_API_KEY || "").trim();
  const secretKey = (env.PATA_SECRET_KEY || "").trim();
  const webhookSecret = (env.PATA_WEBHOOK_SECRET || "").trim();
  const webhookSignatureHeader = (env.PATA_WEBHOOK_SIGNATURE_HEADER || "x-pata-signature").trim().toLowerCase();
  const appUrl = (env.APP_URL || "").trim().replace(/\/+$/, "");
  const requestedMode = env.PATA_PAYMENTS_MODE === "live" ? "live" : "sandbox";
  const enabledFlag = env.PATA_PAYMENTS_ENABLED === "true";
  const requiredVars = getMissingPataEnvVars({
    apiBaseUrl,
    checkoutPath,
    verifyPath,
    merchantId,
    apiKey,
    secretKey,
    webhookSecret
  });
  const active = enabledFlag && requiredVars.length === 0;
  return {
    enabled: active,
    mode: active ? requestedMode : "disabled",
    widgetScriptUrl,
    apiBaseUrl,
    checkoutPath,
    verifyPath,
    merchantId,
    apiKey,
    secretKey,
    webhookSecret,
    webhookSignatureHeader,
    appUrl
  };
}
function getMissingPataEnvVars(partial) {
  const missing = [];
  if (!isConfiguredMerchantId(partial.merchantId)) missing.push("PATA_MERCHANT_ID");
  if (!partial.apiBaseUrl) missing.push("PATA_API_BASE_URL");
  if (!partial.verifyPath) missing.push("PATA_VERIFY_PATH");
  if (!partial.apiKey) missing.push("PATA_API_KEY");
  if (!partial.secretKey) missing.push("PATA_SECRET_KEY");
  if (!partial.webhookSecret) missing.push("PATA_WEBHOOK_SECRET");
  return missing;
}
function generatePaymentReference(product) {
  const rand = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `CTC-${product.code}-${Date.now()}-${rand}`;
}
function normalizeGatewayStatus(raw) {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "succeeded" || val === "success" || val === "paid" || val === "completed") {
    return "succeeded";
  }
  if (val === "cancelled" || val === "canceled" || val === "voided" || val === "expired") {
    return "cancelled";
  }
  if (val === "failed" || val === "declined" || val === "error" || val === "rejected") {
    return "failed";
  }
  return "pending";
}
function verifyWebhookSignature(rawBody, providedSignature, webhookSecret) {
  if (!rawBody || !providedSignature || !webhookSecret) return false;
  const cleaned = providedSignature.trim().replace(/^sha256=/i, "");
  const expectedHex = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  const providedBuf = Buffer.from(cleaned.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "utf8");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
function isSafeHttpsOrLocalhostUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "https:") return true;
    return parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}
function createPataGateway(options = {}) {
  const getConfig = options.getConfig ?? (() => readPataConfigFromEnv(process.env));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const recordsByRef = /* @__PURE__ */ new Map();
  const processedEventIds = /* @__PURE__ */ new Set();
  const deliveredEntitlements = /* @__PURE__ */ new Set();
  const paymentLogs = [];
  const deliveryAdapter = options.deliveryAdapter ?? (async (record) => {
    appendLog(
      "warn",
      "delivery_adapter_unconfigured",
      `Verified payment ${record.reference} recorded; automatic Firestore delivery requires server-side entitlement writer credentials.`,
      record.reference,
      record.userId
    );
    return {
      delivered: false,
      status: "pending_server_writer",
      reason: "Payment verified. Waiting for server-side database entitlement writer configuration."
    };
  });
  function appendLog(level, event, detail, reference, userId) {
    paymentLogs.unshift({
      id: `plog_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      timestampMs: Date.now(),
      level,
      event,
      reference,
      userId,
      detail
    });
    if (paymentLogs.length > 500) {
      paymentLogs.length = 500;
    }
  }
  function getStatusPayload() {
    const cfg = getConfig();
    const missingEnvVars = getMissingPataEnvVars(cfg);
    const configured = missingEnvVars.length === 0;
    const enabled = cfg.enabled && configured;
    return {
      provider: "Pata Payments",
      integrationMode: "widget",
      widgetScriptUrl: cfg.widgetScriptUrl || OFFICIAL_PATA_WIDGET_URL,
      merchantId: enabled ? cfg.merchantId : void 0,
      enabled,
      configured,
      mode: enabled ? cfg.mode : "disabled",
      currency: "USD",
      missingEnvVars,
      message: enabled ? `Pata Payments checkout widget is active (${cfg.mode} mode).` : "Live payments are currently disabled pending parent/guardian merchant ID, server verification endpoints, and secret credentials."
    };
  }
  function listProducts() {
    return Object.values(SERVER_PRODUCT_CATALOG).map((p) => ({
      id: p.id,
      name: p.name,
      priceUsd: p.amountUsd,
      priceLabel: `$${p.amountUsd.toFixed(2)} USD`,
      currency: p.currency,
      tagline: p.tagline,
      effectLabel: p.effectLabel
    }));
  }
  function listRecordsForUser(userId, includeAll = false) {
    const all = Array.from(recordsByRef.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    if (includeAll) return all.slice(0, 200);
    return all.filter((r) => r.userId === userId).slice(0, 50);
  }
  function getLogs(limit = 100) {
    return paymentLogs.slice(0, Math.min(200, Math.max(1, limit)));
  }
  async function deliverOnce(record) {
    if (record.paymentStatus !== "succeeded") {
      return record;
    }
    const entitlementKey = `${record.userId}:${record.productId}`;
    if (record.deliveryStatus === "delivered" || deliveredEntitlements.has(entitlementKey)) {
      record.deliveryStatus = "blocked_duplicate";
      record.updatedAtMs = Date.now();
      appendLog(
        "warn",
        "duplicate_delivery_blocked",
        `Blocked duplicate delivery for ${record.productId} (${record.reference}).`,
        record.reference,
        record.userId
      );
      return record;
    }
    const result = await deliveryAdapter(record);
    record.deliveryStatus = result.status;
    record.updatedAtMs = Date.now();
    if (result.delivered && result.status === "delivered") {
      deliveredEntitlements.add(entitlementKey);
      appendLog(
        "info",
        "product_delivered",
        `Delivered ${record.productId} permanently to ${record.username}.`,
        record.reference,
        record.userId
      );
    }
    return record;
  }
  function prepareWidgetCheckout(params) {
    const product = SERVER_PRODUCT_CATALOG[params.productId];
    if (!product) {
      return { ok: false, statusCode: 400, reason: "Invalid premium product requested." };
    }
    const entitlementKey = `${params.userId}:${product.id}`;
    if (deliveredEntitlements.has(entitlementKey)) {
      return {
        ok: false,
        statusCode: 409,
        reason: `You already own ${product.name}. Duplicate purchases are blocked.`
      };
    }
    const cfg = getConfig();
    const missing = getMissingPataEnvVars(cfg);
    if (!cfg.enabled || missing.length > 0) {
      appendLog(
        "info",
        "widget_checkout_blocked_disabled",
        `Widget checkout attempt for ${product.id} blocked (payments disabled or missing config).`,
        void 0,
        params.userId
      );
      return {
        ok: false,
        statusCode: 503,
        reason: "Live payments are currently disabled until the parent/guardian configures the Pata merchant ID and server-side verification credentials.",
        missingEnvVars: missing
      };
    }
    const reference = generatePaymentReference(product);
    const now = Date.now();
    const record = {
      transactionId: `txn_${crypto.randomBytes(8).toString("hex")}`,
      reference,
      userId: params.userId,
      username: params.username.slice(0, 20) || "Player",
      productId: product.id,
      productName: product.name,
      amount: product.amountUsd,
      currency: product.currency,
      provider: "Pata Payments",
      paymentStatus: "pending",
      deliveryStatus: "not_delivered",
      eventId: "",
      createdAtMs: now,
      updatedAtMs: now
    };
    recordsByRef.set(reference, record);
    appendLog(
      "info",
      "widget_checkout_prepared",
      `Prepared Pata widget checkout record (${product.currency} $${product.amountUsd.toFixed(2)}) for ${product.id}.`,
      reference,
      params.userId
    );
    return {
      ok: true,
      statusCode: 201,
      record,
      merchantId: cfg.merchantId,
      widgetScriptUrl: cfg.widgetScriptUrl || OFFICIAL_PATA_WIDGET_URL,
      product
    };
  }
  async function createCheckout(params) {
    const product = SERVER_PRODUCT_CATALOG[params.productId];
    if (!product) {
      return { ok: false, statusCode: 400, reason: "Invalid premium product requested." };
    }
    const entitlementKey = `${params.userId}:${product.id}`;
    if (deliveredEntitlements.has(entitlementKey)) {
      return {
        ok: false,
        statusCode: 409,
        reason: `You already own ${product.name}. Duplicate purchases are blocked.`
      };
    }
    const cfg = getConfig();
    const missing = getMissingPataEnvVars(cfg);
    if (!cfg.enabled || missing.length > 0) {
      appendLog(
        "info",
        "checkout_blocked_disabled",
        `Checkout attempt for ${product.id} blocked (payments disabled or missing config).`,
        void 0,
        params.userId
      );
      return {
        ok: false,
        statusCode: 503,
        reason: "Live payments are currently disabled until parent/guardian Pata merchant approval and server credentials are configured.",
        missingEnvVars: missing
      };
    }
    if (!cfg.checkoutPath) {
      return {
        ok: false,
        statusCode: 400,
        reason: "Use the official Pata checkout widget endpoint (/api/payments/pata/prepare-widget) or configure PATA_CHECKOUT_PATH."
      };
    }
    const reference = generatePaymentReference(product);
    const now = Date.now();
    const baseUrl = (params.returnBaseUrl || cfg.appUrl || "").replace(/\/+$/, "");
    const checkoutEndpoint = `${cfg.apiBaseUrl}${cfg.checkoutPath.startsWith("/") ? "" : "/"}${cfg.checkoutPath}`;
    if (!isSafeHttpsOrLocalhostUrl(checkoutEndpoint)) {
      return { ok: false, statusCode: 500, reason: "Configured PATA_API_BASE_URL must use HTTPS." };
    }
    const record = {
      transactionId: `txn_${crypto.randomBytes(8).toString("hex")}`,
      reference,
      userId: params.userId,
      username: params.username.slice(0, 20) || "Player",
      productId: product.id,
      productName: product.name,
      amount: product.amountUsd,
      currency: product.currency,
      provider: "Pata Payments",
      paymentStatus: "created",
      deliveryStatus: "not_delivered",
      eventId: "",
      createdAtMs: now,
      updatedAtMs: now
    };
    recordsByRef.set(reference, record);
    const requestBody = {
      merchantId: cfg.merchantId,
      reference,
      amount: product.amountUsd,
      amountMinor: product.amountCents,
      currency: product.currency,
      description: `Click the Coin \u2014 ${product.name}`,
      customer: {
        id: params.userId,
        username: record.username,
        email: params.email || void 0
      },
      returnUrl: baseUrl ? `${baseUrl}/?payment=return&ref=${encodeURIComponent(reference)}` : void 0,
      cancelUrl: baseUrl ? `${baseUrl}/?payment=cancelled&ref=${encodeURIComponent(reference)}` : void 0,
      webhookUrl: baseUrl ? `${baseUrl}/api/payments/pata/webhook` : void 0,
      metadata: {
        userId: params.userId,
        productId: product.id,
        reference
      }
    };
    try {
      const response = await fetchImpl(checkoutEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
          "X-Merchant-Id": cfg.merchantId
        },
        body: JSON.stringify(requestBody)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        record.paymentStatus = "failed";
        record.failureReason = String(data.message || data.error || `Gateway HTTP ${response.status}`);
        record.updatedAtMs = Date.now();
        appendLog("error", "checkout_creation_failed", record.failureReason, reference, params.userId);
        return {
          ok: false,
          statusCode: 502,
          reason: "Unable to initiate Pata checkout session. Please try again later."
        };
      }
      const checkoutUrl = String(data.checkoutUrl || data.checkout_url || data.paymentUrl || data.redirectUrl || "");
      const providerTxId = String(data.transactionId || data.transaction_id || data.id || record.transactionId);
      if (!checkoutUrl || !isSafeHttpsOrLocalhostUrl(checkoutUrl)) {
        record.paymentStatus = "failed";
        record.failureReason = "Gateway response missing valid HTTPS checkout URL.";
        record.updatedAtMs = Date.now();
        appendLog("error", "checkout_missing_url", record.failureReason, reference, params.userId);
        return { ok: false, statusCode: 502, reason: "Payment gateway returned an invalid checkout URL." };
      }
      record.transactionId = providerTxId;
      record.checkoutUrl = checkoutUrl;
      record.paymentStatus = "pending";
      record.updatedAtMs = Date.now();
      appendLog(
        "info",
        "checkout_created",
        `Created pending ${product.currency} $${product.amountUsd.toFixed(2)} checkout for ${product.id}.`,
        reference,
        params.userId
      );
      return { ok: true, statusCode: 201, record, checkoutUrl };
    } catch (err) {
      record.paymentStatus = "failed";
      record.failureReason = err instanceof Error ? err.message : "Network error reaching gateway.";
      record.updatedAtMs = Date.now();
      appendLog("error", "checkout_network_error", record.failureReason, reference, params.userId);
      return {
        ok: false,
        statusCode: 502,
        reason: "Could not reach Pata Payments right now. No charge was confirmed."
      };
    }
  }
  async function verifyPaymentWithProvider(params) {
    const record = recordsByRef.get(params.reference);
    if (!record) {
      return { ok: false, statusCode: 404, reason: "Payment reference not found." };
    }
    if (!params.isAdminOwner && record.userId !== params.requesterUid) {
      return { ok: false, statusCode: 403, reason: "Not authorized to inspect this payment." };
    }
    const cfg = getConfig();
    if (!cfg.enabled) {
      return {
        ok: false,
        statusCode: 503,
        reason: "Live payment verification is disabled until merchant setup is complete."
      };
    }
    const resolvedPath = cfg.verifyPath.includes(":reference") ? cfg.verifyPath.replace(":reference", encodeURIComponent(record.reference)) : `${cfg.verifyPath.replace(/\/+$/, "")}/${encodeURIComponent(record.reference)}`;
    const verifyUrl = `${cfg.apiBaseUrl}${resolvedPath.startsWith("/") ? "" : "/"}${resolvedPath}`;
    if (!isSafeHttpsOrLocalhostUrl(verifyUrl)) {
      return { ok: false, statusCode: 500, reason: "Configured verify URL must use HTTPS." };
    }
    try {
      const response = await fetchImpl(verifyUrl, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          "X-Merchant-Id": cfg.merchantId
        }
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        appendLog("warn", "verify_http_error", `Verify returned HTTP ${response.status}`, record.reference, record.userId);
        return { ok: false, statusCode: 502, reason: "Could not verify payment status with Pata Payments." };
      }
      const nextStatus = normalizeGatewayStatus(data.status || data.paymentStatus || data.state);
      const returnedAmount = data.amount !== void 0 ? Number(data.amount) : record.amount;
      const returnedCurrency = String(data.currency || record.currency).toUpperCase();
      if (nextStatus === "succeeded" && (Math.abs(returnedAmount - record.amount) > 1e-3 || returnedCurrency !== record.currency)) {
        record.paymentStatus = "failed";
        record.failureReason = "Amount or currency mismatch during server verification.";
        record.updatedAtMs = Date.now();
        appendLog("error", "verify_amount_mismatch", record.failureReason, record.reference, record.userId);
        return { ok: false, statusCode: 400, reason: record.failureReason };
      }
      record.paymentStatus = nextStatus;
      record.updatedAtMs = Date.now();
      if (nextStatus === "succeeded") {
        await deliverOnce(record);
      } else {
        appendLog(
          "info",
          `payment_${nextStatus}`,
          `Direct verification returned status "${nextStatus}". No product delivered.`,
          record.reference,
          record.userId
        );
      }
      return { ok: true, statusCode: 200, record };
    } catch {
      return { ok: false, statusCode: 502, reason: "Network error verifying payment with Pata." };
    }
  }
  async function processWebhook(params) {
    const cfg = getConfig();
    if (!cfg.enabled || !cfg.webhookSecret) {
      return {
        ok: false,
        statusCode: 503,
        reason: "Pata Payments webhook is disabled until merchant setup is complete."
      };
    }
    if (!params.rawBody || !params.signatureHeader) {
      return { ok: false, statusCode: 400, reason: "Missing webhook signature or payload." };
    }
    if (!verifyWebhookSignature(params.rawBody, params.signatureHeader, cfg.webhookSecret)) {
      appendLog("warn", "webhook_bad_signature", "Rejected webhook with invalid HMAC signature.");
      return { ok: false, statusCode: 401, reason: "Invalid webhook signature." };
    }
    const eventId = String(params.body?.eventId || params.body?.event_id || "").trim();
    const reference = String(params.body?.reference || params.body?.orderReference || "").trim();
    if (!eventId || eventId.length > 128 || !reference) {
      return { ok: false, statusCode: 400, reason: "Missing required eventId or reference." };
    }
    if (processedEventIds.has(eventId)) {
      appendLog("warn", "webhook_duplicate_ignored", `Ignored duplicate webhook event ${eventId}.`, reference);
      return { ok: false, statusCode: 409, reason: "Duplicate webhook event ignored." };
    }
    processedEventIds.add(eventId);
    if (processedEventIds.size > 5e3) {
      const oldest = processedEventIds.values().next().value;
      if (oldest) processedEventIds.delete(oldest);
    }
    const record = recordsByRef.get(reference);
    if (!record) {
      appendLog("warn", "webhook_unknown_reference", `Received webhook for unknown reference ${reference}.`, reference);
      return { ok: false, statusCode: 404, reason: "Order reference not found." };
    }
    record.eventId = eventId;
    record.updatedAtMs = Date.now();
    const verifyRes = await verifyPaymentWithProvider({
      reference,
      requesterUid: record.userId,
      isAdminOwner: true
    });
    if (!verifyRes.ok) {
      return { ok: false, statusCode: verifyRes.statusCode, reason: verifyRes.reason };
    }
    return { ok: true, statusCode: 200, record: verifyRes.record };
  }
  return {
    getStatusPayload,
    listProducts,
    listRecordsForUser,
    getLogs,
    prepareWidgetCheckout,
    createCheckout,
    verifyPaymentWithProvider,
    processWebhook,
    _recordsByRef: recordsByRef
  };
}

// server.ts
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var VALID_COIN_IDS = new Set(COINS.map((c) => c.id));
var pataGateway = createPataGateway();
var SIGNING_SECRET = process.env.SCORE_SIGNING_SECRET || crypto2.randomBytes(32).toString("hex");
var AUTHORIZED_OWNER_EMAIL = "juniorxxinbloxx@gmail.com";
var GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var FIREBASE_PROJECT_ID = "";
var FIRESTORE_DATABASE_ID = "(default)";
try {
  const cfgPath = path.resolve(__dirname, "firebase-applet-config.json");
  if (fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    FIREBASE_PROJECT_ID = String(parsed.projectId || "");
    if (parsed.firestoreDatabaseId) {
      FIRESTORE_DATABASE_ID = String(parsed.firestoreDatabaseId);
    }
  }
} catch {
  FIREBASE_PROJECT_ID = "";
}
var certCache = null;
async function getGooglePublicCerts() {
  const now = Date.now();
  if (certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }
  const resp = await fetch(GOOGLE_CERTS_URL);
  if (!resp.ok) {
    throw new Error("Could not retrieve Firebase signing certificates.");
  }
  const certs = await resp.json();
  const cacheControl = resp.headers.get("cache-control") || "";
  const match = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = match ? Math.min(3600, Math.max(60, Number(match[1]))) : 300;
  certCache = { certs, expiresAtMs: now + ttlSec * 1e3 };
  return certs;
}
function decodeBase64Url(segment) {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Buffer.from(padded, "base64");
}
function computeEmailSha256(email) {
  return crypto2.createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
async function verifyFirebaseBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3 || !FIREBASE_PROJECT_ID) return null;
  try {
    const header = JSON.parse(decodeBase64Url(parts[0]).toString("utf8"));
    if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
    const certs = await getGooglePublicCerts();
    const certPem = certs[header.kid];
    if (!certPem) return null;
    const signedData = `${parts[0]}.${parts[1]}`;
    const signature = decodeBase64Url(parts[2]);
    const isValidSig = crypto2.verify(
      "RSA-SHA256",
      Buffer.from(signedData),
      certPem,
      signature
    );
    if (!isValidSig) return null;
    const payload = JSON.parse(decodeBase64Url(parts[1]).toString("utf8"));
    const nowSec = Math.floor(Date.now() / 1e3);
    if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) return null;
    if (payload.aud !== FIREBASE_PROJECT_ID) return null;
    if (typeof payload.sub !== "string" || payload.sub.length < 1 || payload.sub.length > 128) {
      return null;
    }
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;
    if (payload.firebase?.sign_in_provider === "anonymous" || typeof payload.email !== "string" || payload.email.trim().length < 3) {
      return null;
    }
    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: payload.email_verified === true,
      signInProvider: typeof payload.firebase?.sign_in_provider === "string" ? payload.firebase.sign_in_provider : null
    };
  } catch {
    return null;
  }
}
var ownerUidCache = null;
async function resolveAuthorizedOwnerUid() {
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
    const resp = await fetch(url, { method: "GET" });
    if (resp.status === 404) {
      const res2 = { ok: true, exists: false, ownerUid: null };
      ownerUidCache = { resolution: res2, expiresAtMs: now + 5e3 };
      return res2;
    }
    if (!resp.ok) {
      return { ok: false, exists: false, ownerUid: null };
    }
    const data = await resp.json();
    const ownerUid = data.fields?.ownerId?.stringValue?.trim() || null;
    if (!ownerUid) {
      return { ok: false, exists: false, ownerUid: null };
    }
    const res = { ok: true, exists: true, ownerUid };
    ownerUidCache = { resolution: res, expiresAtMs: now + 6e4 };
    return res;
  } catch {
    return { ok: false, exists: false, ownerUid: null };
  }
}
async function isAuthorizedOwner(user) {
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
  return true;
}
function isValidNumber(value, min = 0, max = 1e30) {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function isValidLevelMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 20) return false;
  return entries.every(
    ([key, val]) => key.length > 0 && key.length <= 40 && typeof val === "number" && Number.isInteger(val) && val >= 0 && val <= 1e3
  );
}
function isValidSnapshot(value) {
  if (!value || typeof value !== "object") return false;
  const s = value;
  if (!isValidNumber(s.balance) || !isValidNumber(s.lifetimeEarnings) || !isValidNumber(s.runEarnings) || !isValidNumber(s.totalClicks, 0, 1e12) || !isValidNumber(s.rebirthCount, 0, 1e4) || !isValidNumber(s.lastSavedAtMs, 16e11, 41024448e5)) {
    return false;
  }
  if (!Number.isInteger(s.totalClicks) || !Number.isInteger(s.rebirthCount)) return false;
  if (s.isVerifiedOwner !== void 0 && typeof s.isVerifiedOwner !== "boolean") return false;
  if (s.hasDoubleMoney !== void 0 && typeof s.hasDoubleMoney !== "boolean") return false;
  if (!isValidLevelMap(s.clickUpgradeLevels) || !isValidLevelMap(s.mpsUpgradeLevels)) return false;
  if (!Array.isArray(s.ownedCoinIds) || s.ownedCoinIds.length < 1 || s.ownedCoinIds.length > 30) {
    return false;
  }
  if (!s.ownedCoinIds.every(
    (id) => typeof id === "string" && VALID_COIN_IDS.has(id)
  )) {
    return false;
  }
  if (typeof s.equippedCoinId !== "string" || !s.ownedCoinIds.includes(s.equippedCoinId)) {
    return false;
  }
  return true;
}
function signReceipt(payload) {
  return crypto2.createHmac("sha256", SIGNING_SECRET).update(JSON.stringify(payload)).digest("hex");
}
function getFirestoreBaseUrl() {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents`;
}
function getFirestoreDocName(docPath) {
  return `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents/${docPath}`;
}
function toFsValue(value) {
  if (value === null || value === void 0) return { nullValue: null };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { doubleValue: 0 };
    if (Number.isInteger(value) && Math.abs(value) <= 9007199254740991) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (typeof value === "string") return { stringValue: value };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => toFsValue(item)) } };
  }
  if (typeof value === "object") {
    const fields = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== void 0) fields[k] = toFsValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}
function toFsFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== void 0) fields[k] = toFsValue(v);
  }
  return fields;
}
function fromFsValue(val) {
  if (!val) return void 0;
  if ("nullValue" in val) return null;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("stringValue" in val) return val.stringValue;
  if ("timestampValue" in val) {
    const ms = Date.parse(val.timestampValue);
    return Number.isFinite(ms) ? ms : 0;
  }
  if ("arrayValue" in val) {
    return (val.arrayValue.values || []).map((item) => fromFsValue(item));
  }
  if ("mapValue" in val) {
    const out = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = fromFsValue(v);
    }
    return out;
  }
  return void 0;
}
function fromFsDoc(doc) {
  const out = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFsValue(v);
  }
  return out;
}
function getBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 10 ? token : null;
}
async function fsGetDoc(docPath, bearerToken, timeoutMs = 1e4) {
  if (!FIREBASE_PROJECT_ID || !FIRESTORE_DATABASE_ID) {
    return { exists: false, data: null, errorStatus: 500, errorText: "Firestore not configured" };
  }
  const headers = {};
  if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${getFirestoreBaseUrl()}/${docPath}`, {
      method: "GET",
      headers,
      signal: controller.signal
    });
    if (resp.status === 404) {
      return { exists: false, data: null };
    }
    if (!resp.ok) {
      const errorText = await resp.text().catch(() => "");
      return { exists: false, data: null, errorStatus: resp.status, errorText };
    }
    const doc = await resp.json();
    return {
      exists: true,
      data: fromFsDoc(doc),
      updateTime: doc.updateTime
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      exists: false,
      data: null,
      errorStatus: isAbort ? 504 : 503,
      errorText: isAbort ? "Firestore request timed out" : "Firestore network error"
    };
  } finally {
    clearTimeout(timer);
  }
}
async function fsCommitWrites(writes, bearerToken, timeoutMs = 1e4) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_PROJECT_ID
  )}/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/documents:commit`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ writes }),
      signal: controller.signal
    });
    if (!resp.ok) {
      const errorText = await resp.text().catch(() => "");
      return { ok: false, status: resp.status, errorText };
    }
    return { ok: true, status: 200 };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      ok: false,
      status: isAbort ? 504 : 503,
      errorText: isAbort ? "Firestore commit timed out" : "Firestore network error"
    };
  } finally {
    clearTimeout(timer);
  }
}
async function fsListCollection(collectionId, bearerToken, pageSize = 300) {
  const safeSize = Math.max(1, Math.min(500, Math.floor(pageSize)));
  const url = `${getFirestoreBaseUrl()}/${encodeURIComponent(collectionId)}?pageSize=${safeSize}`;
  const resp = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${bearerToken}` }
  });
  if (!resp.ok) {
    const errorText = await resp.text().catch(() => "");
    return { ok: false, docs: [], errorText };
  }
  const payload = await resp.json();
  const docs = (payload.documents || []).map((d) => {
    const nameParts = (d.name || "").split("/");
    return {
      id: nameParts[nameParts.length - 1] || "",
      data: fromFsDoc(d)
    };
  });
  return { ok: true, docs };
}
var eventConfigCache = null;
var globalGameConfigCache = null;
var SAFE_TX_ID_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;
var EVENT_SHOP_COIN_MAP = new Map(EVENT_SHOP_COINS.map((c) => [c.id, c]));
var PREMIUM_COIN_ID_SET = new Set(PREMIUM_COIN_IDS);
var clickRateTracker = /* @__PURE__ */ new Map();
var spinCooldownMap = /* @__PURE__ */ new Map();
var rebirthInFlightUids = /* @__PURE__ */ new Set();
var saveInFlightUids = /* @__PURE__ */ new Set();
var recentSaveTxCache = /* @__PURE__ */ new Map();
async function fetchCachedGlobalEventMultiplier() {
  const now = Date.now();
  if (globalGameConfigCache && globalGameConfigCache.expiresAtMs > now) {
    return {
      eventActive: globalGameConfigCache.eventActive,
      eventMultiplier: globalGameConfigCache.eventMultiplier
    };
  }
  const cfgRes = await fsGetDoc("gameConfig/global").catch(() => null);
  const cfgData = cfgRes && cfgRes.exists ? cfgRes.data : null;
  const eventActive = cfgData?.eventActive === true;
  const eventMultiplier = eventActive && typeof cfgData?.eventMultiplier === "number" && Number.isFinite(cfgData.eventMultiplier) && cfgData.eventMultiplier >= 1 && cfgData.eventMultiplier <= 10 ? cfgData.eventMultiplier : 1;
  globalGameConfigCache = {
    eventActive,
    eventMultiplier,
    expiresAtMs: now + 5e3
  };
  return { eventActive, eventMultiplier };
}
function mapsEqual(a, b) {
  const aKeys = Object.keys(a).filter((k) => (a[k] || 0) > 0);
  const bKeys = Object.keys(b).filter((k) => (b[k] || 0) > 0);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => a[k] === b[k]);
}
function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
function sanitizeLevelMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, v] of Object.entries(raw).slice(0, 20)) {
    if (k.length > 0 && k.length <= 40) {
      const safe = Math.max(0, Math.min(1e3, Math.floor(Number(v) || 0)));
      if (safe > 0) out[k] = safe;
    }
  }
  return out;
}
function roundMoney4(n) {
  return Math.max(0, Math.round((Number.isFinite(n) ? n : 0) * 1e4) / 1e4);
}
function parseEventConfigDoc(raw) {
  if (!raw) return { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
  const deadlineIso = typeof raw.deadlineIso === "string" && Number.isFinite(Date.parse(raw.deadlineIso)) ? raw.deadlineIso : DEFAULT_NEW_YEAR_EVENT_CONFIG.deadlineIso;
  const rawPolicy = raw.currencyExpirationPolicy;
  const currencyExpirationPolicy = rawPolicy === "freeze" || rawPolicy === "convert_disabled" ? rawPolicy : "preserve";
  return {
    eventId: NEW_YEAR_EVENT_ID,
    title: typeof raw.title === "string" && raw.title.trim().length > 0 ? raw.title.trim().slice(0, 80) : DEFAULT_NEW_YEAR_EVENT_CONFIG.title,
    enabled: raw.enabled !== false,
    deadlineIso,
    deadlineMs: Date.parse(deadlineIso),
    timezone: typeof raw.timezone === "string" && raw.timezone.trim().length > 0 ? raw.timezone.trim().slice(0, 60) : DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone,
    currencyExpirationPolicy,
    updatedByUid: typeof raw.updatedByUid === "string" ? raw.updatedByUid : "",
    updatedByUsername: typeof raw.updatedByUsername === "string" ? raw.updatedByUsername : "",
    updatedAtMs: typeof raw.updatedAt === "number" ? raw.updatedAt : 0
  };
}
async function fetchActiveEventConfig(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && eventConfigCache && eventConfigCache.expiresAtMs > now) {
    return eventConfigCache.config;
  }
  const res = await fsGetDoc(`eventConfig/${NEW_YEAR_EVENT_ID}`).catch(() => null);
  const config = res && res.exists ? parseEventConfigDoc(res.data) : { ...DEFAULT_NEW_YEAR_EVENT_CONFIG };
  eventConfigCache = { config, expiresAtMs: now + 1e4 };
  return config;
}
function getPart2ServerState(serverTimeMs) {
  const part2Released = isNewYearPart2Released(serverTimeMs);
  return {
    part2Released,
    part2ReleaseIso: PART2_RELEASE_ISO,
    part2ReleaseMs: PART2_RELEASE_MS,
    part2Timezone: PART2_TIMEZONE,
    part2CountdownMs: getPart2CountdownMs(serverTimeMs),
    maxRebirthLevel: getMaxRebirthLevelForTime(part2Released),
    wheelRewards: getActiveWheelRewards(serverTimeMs),
    part2WheelRewards: NEW_YEAR_PART2_WHEEL_REWARDS
  };
}
function parseEventProgressDoc(userId, username, raw) {
  if (!raw) return createInitialEventProgress(userId, username);
  const rawCounts = raw.wheelRewardCounts;
  const wheelRewardCounts = {};
  if (rawCounts && typeof rawCounts === "object" && !Array.isArray(rawCounts)) {
    for (const [k, v] of Object.entries(rawCounts)) {
      const n = Math.max(0, Math.floor(Number(v) || 0));
      if (n > 0) wheelRewardCounts[k] = n;
    }
  }
  const boostMult = normalizeTempBoostMultiplier(raw.activeBoostMultiplier);
  return {
    userId,
    username: typeof raw.username === "string" && raw.username.length >= 3 ? raw.username : username,
    fireworksBalance: Math.max(0, Math.floor(Number(raw.fireworksBalance || 0))),
    totalFireworksEarned: Math.max(0, Math.floor(Number(raw.totalFireworksEarned || 0))),
    totalFireworksSpent: Math.max(0, Math.floor(Number(raw.totalFireworksSpent || 0))),
    validatedEventClicks: Math.max(0, Math.floor(Number(raw.validatedEventClicks || 0))),
    rewardedClickCycles: Math.max(0, Math.floor(Number(raw.rewardedClickCycles || 0))),
    ownedEventCoinIds: Array.isArray(raw.ownedEventCoinIds) ? Array.from(new Set(raw.ownedEventCoinIds.map(String).filter((id) => EVENT_COIN_IDS.has(id)))) : [],
    wheelSpinsCount: Math.max(0, Math.floor(Number(raw.wheelSpinsCount || 0))),
    wheelRewardCounts,
    activeBoostMultiplier: boostMult,
    activeBoostStartedAtMs: Math.max(0, Math.floor(Number(raw.activeBoostStartedAtMs || 0))),
    activeBoostExpiresAtMs: Math.max(0, Math.floor(Number(raw.activeBoostExpiresAtMs || 0))),
    lastClickRecordedAtMs: Math.max(0, Math.floor(Number(raw.lastClickRecordedAtMs || 0))),
    lastSpinAtMs: Math.max(0, Math.floor(Number(raw.lastSpinAtMs || 0))),
    updatedAtMs: typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now()
  };
}
function buildEventProgressFsFields(progress) {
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
    lastSpinAtMs: progress.lastSpinAtMs
  });
}
function buildEventTxFsWrite(tx) {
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
        serverTimeMs: tx.serverTimeMs
      })
    },
    updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
    currentDocument: { exists: false }
  };
}
async function startServer() {
  const app = express();
  app.disable("x-powered-by");
  const extraCorsOrigins = new Set(
    (process.env.ALLOWED_CORS_ORIGINS || "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter((s) => s.startsWith("https://"))
  );
  const isAllowedCorsOrigin = (origin) => {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== "https:") return null;
      const normalizedOrigin = parsed.origin;
      if (extraCorsOrigins.has(normalizedOrigin)) return normalizedOrigin;
      const host = parsed.hostname.toLowerCase();
      const allowed = host === "itch.io" || host.endsWith(".itch.io") || host === "itch.zone" || host.endsWith(".itch.zone") || host === "hwcdn.net" || host.endsWith(".hwcdn.net");
      return allowed ? normalizedOrigin : null;
    } catch {
      return null;
    }
  };
  app.use("/api", (req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigin = typeof origin === "string" ? isAllowedCorsOrigin(origin) : null;
    if (allowedOrigin) {
      res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
      res.append("Vary", "Origin");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.setHeader("Access-Control-Max-Age", "86400");
      if (req.method === "OPTIONS") {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(
    express.json({
      limit: "64kb",
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      }
    })
  );
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });
  app.get("/api/payments/status", (_req, res) => {
    res.json(pataGateway.getStatusPayload());
  });
  app.get("/api/payments/products", (_req, res) => {
    res.json({ products: pataGateway.listProducts() });
  });
  app.get("/api/auth/session", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({
        authenticated: false,
        uid: null,
        email: null,
        emailHash: null,
        emailVerified: false,
        signInProvider: null,
        isOwner: false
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
      isOwner
    });
  });
  app.post("/api/auth/validate-registration", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ ok: false, reason: "Please sign in before creating an account." });
      return;
    }
    if (!user.email) {
      res.status(403).json({
        ok: false,
        reason: "An email address is required on your authentication account."
      });
      return;
    }
    const body = req.body;
    const username = typeof body?.username === "string" ? body.username.trim() : "";
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      res.status(400).json({
        ok: false,
        reason: "Username must be 3\u201320 characters using only letters, numbers, or underscores."
      });
      return;
    }
    const key = username.toLowerCase();
    if (["guest", "guestplayer", "anonymous", "anon", "coinplayer", "loading"].includes(key)) {
      res.status(400).json({
        ok: false,
        reason: "Guest or placeholder usernames are not allowed. Choose a unique player username."
      });
      return;
    }
    const isOwner = await isAuthorizedOwner(user);
    if (key === "junior_owner" && !isOwner) {
      res.status(403).json({
        ok: false,
        reason: 'The username "junior_owner" is reserved exclusively for the verified site owner.'
      });
      return;
    }
    if (FIREBASE_PROJECT_ID && FIRESTORE_DATABASE_ID) {
      try {
        const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          FIREBASE_PROJECT_ID
        )}/databases/${encodeURIComponent(
          FIRESTORE_DATABASE_ID
        )}/documents/usernames/${encodeURIComponent(key)}`;
        const claimResp = await fetch(url, { method: "GET" });
        if (claimResp.ok) {
          const claimData = await claimResp.json();
          const claimedByUid = claimData.fields?.ownerId?.stringValue;
          if (claimedByUid && claimedByUid !== user.uid) {
            res.status(409).json({
              ok: false,
              reason: `The username "${username}" is already taken. Please choose another.`
            });
            return;
          }
        }
      } catch {
      }
    }
    res.json({
      ok: true,
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      emailHash: computeEmailSha256(user.email),
      username,
      isOwner
    });
  });
  app.post("/api/logs/auth-error", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req).catch(() => null);
    const body = req.body;
    const safeStr = (val, max = 140) => typeof val === "string" ? val.replace(/[\r\n\t]+/g, " ").slice(0, max) : "";
    console.error("[auth-diagnostic]", {
      ts: (/* @__PURE__ */ new Date()).toISOString(),
      uid: user?.uid || "unauthenticated",
      emailVerified: user?.emailVerified ?? false,
      signInProvider: user?.signInProvider ?? null,
      context: safeStr(body?.context, 60),
      operationType: safeStr(body?.operationType, 20),
      path: safeStr(body?.path, 120),
      code: safeStr(body?.code, 60),
      summary: safeStr(body?.summary, 180)
    });
    res.status(204).end();
  });
  app.get("/api/payments/records", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({ ok: false, reason: "Sign in required to view payment records." });
      return;
    }
    const isAdminOwner = await isAuthorizedOwner(user);
    res.json({
      ok: true,
      records: pataGateway.listRecordsForUser(user.uid, isAdminOwner),
      logs: isAdminOwner ? pataGateway.getLogs(50) : void 0
    });
  });
  app.post("/api/payments/pata/prepare-widget", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        reason: "Please sign in with a verified account before starting checkout."
      });
      return;
    }
    const body = req.body;
    const productId = typeof body?.productId === "string" ? body.productId : "";
    const username = typeof body?.username === "string" ? body.username.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) : `Player_${user.uid.slice(0, 6)}`;
    const result = pataGateway.prepareWidgetCheckout({
      userId: user.uid,
      username,
      productId
    });
    if (!result.ok) {
      res.status(result.statusCode).json({
        ok: false,
        reason: result.reason,
        missingEnvVars: result.missingEnvVars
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
      record: result.record
    });
  });
  app.post("/api/payments/pata/create-checkout", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({
        ok: false,
        reason: "Please sign in with a verified account before initiating checkout."
      });
      return;
    }
    const body = req.body;
    const productId = typeof body?.productId === "string" ? body.productId : "";
    const username = typeof body?.username === "string" ? body.username.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 20) : `Player_${user.uid.slice(0, 6)}`;
    const result = await pataGateway.createCheckout({
      userId: user.uid,
      username,
      email: user.email,
      productId,
      returnBaseUrl: process.env.APP_URL
    });
    if (!result.ok) {
      res.status(result.statusCode).json({
        ok: false,
        reason: result.reason,
        missingEnvVars: result.missingEnvVars
      });
      return;
    }
    res.status(result.statusCode).json({
      ok: true,
      reference: result.record.reference,
      transactionId: result.record.transactionId,
      checkoutUrl: result.checkoutUrl,
      record: result.record
    });
  });
  app.get("/api/payments/pata/verify/:reference", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user || !user.emailVerified) {
      res.status(401).json({ ok: false, reason: "Sign in required to verify payment status." });
      return;
    }
    const reference = String(req.params.reference || "").trim();
    const isAdminOwner = await isAuthorizedOwner(user);
    const result = await pataGateway.verifyPaymentWithProvider({
      reference,
      requesterUid: user.uid,
      isAdminOwner
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, reason: result.reason });
      return;
    }
    res.json({ ok: true, record: result.record });
  });
  app.post("/api/payments/pata/webhook", async (req, res) => {
    const cfg = readPataConfigFromEnv(process.env);
    const sigRaw = req.headers[cfg.webhookSignatureHeader];
    const signatureHeader = typeof sigRaw === "string" ? sigRaw : void 0;
    const rawBody = req.rawBody;
    const result = await pataGateway.processWebhook({
      rawBody,
      signatureHeader,
      body: req.body
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, reason: result.reason });
      return;
    }
    res.status(result.statusCode).json({
      ok: true,
      reference: result.record?.reference,
      paymentStatus: result.record?.paymentStatus,
      deliveryStatus: result.record?.deliveryStatus
    });
  });
  app.get("/api/admin/verify", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ authorized: false, reason: "Valid Firebase session required." });
      return;
    }
    const isAuthorized = await isAuthorizedOwner(user);
    if (!isAuthorized) {
      res.status(403).json({ authorized: false, reason: "Administrator access denied." });
      return;
    }
    res.json({
      authorized: true,
      uid: user.uid,
      emailVerified: true,
      verifiedAtMs: Date.now()
    });
  });
  app.post("/api/admin/validate-action", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!await isAuthorizedOwner(user)) {
      res.status(403).json({ ok: false, reason: "Administrator access denied." });
      return;
    }
    const body = req.body;
    const action = typeof body?.action === "string" ? body.action : "";
    const allowedActions = /* @__PURE__ */ new Set(["give", "ban", "unban", "reset_player", "announcement", "config"]);
    if (!allowedActions.has(action)) {
      res.status(400).json({ ok: false, reason: "Unsupported admin action." });
      return;
    }
    if (body?.amount !== void 0) {
      if (typeof body.amount !== "number" || !Number.isFinite(body.amount) || body.amount < 0 || body.amount > 1e15) {
        res.status(400).json({ ok: false, reason: "Invalid numeric grant amount." });
        return;
      }
    }
    if (body?.reason !== void 0 && (typeof body.reason !== "string" || body.reason.length > 300)) {
      res.status(400).json({ ok: false, reason: "Reason text exceeds maximum length." });
      return;
    }
    res.json({
      ok: true,
      adminUid: user.uid,
      validatedAtMs: Date.now()
    });
  });
  app.post("/api/admin/reset-player", async (req, res) => {
    const user = await verifyFirebaseBearerToken(req);
    if (!user) {
      res.status(401).json({ ok: false, reason: "Valid Firebase session required." });
      return;
    }
    if (!await isAuthorizedOwner(user)) {
      res.status(403).json({ ok: false, reason: "Only the verified owner account may reset players." });
      return;
    }
    const body = req.body;
    const targetUsername = typeof body?.targetUsername === "string" ? body.targetUsername.trim() : "";
    const targetUserId = typeof body?.targetUserId === "string" ? body.targetUserId.trim() : "";
    const confirmation = typeof body?.confirmation === "string" ? body.confirmation.trim() : "";
    const confirmedStep = body?.confirmedStep === true;
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(targetUsername)) {
      res.status(400).json({ ok: false, reason: "Valid target username is required." });
      return;
    }
    if (!targetUserId || targetUserId.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(targetUserId)) {
      res.status(400).json({ ok: false, reason: "Valid target player ID is required." });
      return;
    }
    if (!confirmedStep || confirmation !== "RESET") {
      res.status(400).json({
        ok: false,
        reason: 'Second confirmation and exact typed confirmation "RESET" are required.'
      });
      return;
    }
    const isSelfReset = targetUserId === user.uid;
    const nowMs = Date.now();
    const categoriesReset = [
      "Money balance",
      "Lifetime & run earnings",
      "Total clicks",
      "Click & MPS upgrades",
      "Regular purchased coins & equipped coin",
      "Rebirth count & progress",
      "Achievements",
      "Daily rewards & streak",
      "Leaderboard ranking stats"
    ];
    res.json({
      ok: true,
      adminUid: user.uid,
      adminUsername: "junior_owner",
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
        equippedCoinId: "bronze_starter",
        claimedAchievementIds: [],
        rebirthCount: 0,
        loginStreak: 0,
        lastDailyClaimDate: "",
        lastSavedAtMs: nowMs
      },
      signature: signReceipt({
        action: "reset_player",
        adminUid: user.uid,
        targetUserId,
        authorizedAtMs: nowMs
      })
    });
  });
  app.post("/api/validate-progress", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    if (!tokenUser) {
      res.status(401).json({
        accepted: false,
        reason: "Authentication required. Please sign in with a registered account."
      });
      return;
    }
    const verifiedUid = tokenUser.uid;
    const body = req.body;
    if (typeof body?.ownerId !== "string" || body.ownerId !== verifiedUid) {
      res.status(403).json({
        accepted: false,
        reason: "Account UID mismatch on progress sync."
      });
      return;
    }
    if (!body || !isValidSnapshot(body.next)) {
      res.status(400).json({
        accepted: false,
        reason: "Invalid progress snapshot payload."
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
        reason: "New Year Part 2 coins unlock on December 31, 2026 at 00:00 Botswana time."
      });
      return;
    }
    if (next.lifetimeEarnings + 0.01 < next.runEarnings) {
      res.status(400).json({
        accepted: false,
        reason: "Lifetime earnings cannot be lower than current run earnings."
      });
      return;
    }
    if (next.balance > next.lifetimeEarnings + 1) {
      res.status(400).json({
        accepted: false,
        reason: "Balance cannot exceed lifetime earnings."
      });
      return;
    }
    let maxAllowedDelta = 5e4;
    if (body.previous !== null && body.previous !== void 0) {
      if (!isValidSnapshot(body.previous)) {
        res.status(400).json({
          accepted: false,
          reason: "Invalid baseline progress snapshot."
        });
        return;
      }
      const prev = body.previous;
      if (next.lifetimeEarnings + 1e-3 < prev.lifetimeEarnings) {
        res.status(400).json({
          accepted: false,
          reason: "Lifetime earnings cannot decrease."
        });
        return;
      }
      if (next.totalClicks < prev.totalClicks) {
        res.status(400).json({
          accepted: false,
          reason: "Click count cannot decrease."
        });
        return;
      }
      if (next.rebirthCount < prev.rebirthCount || next.rebirthCount > prev.rebirthCount + 1) {
        res.status(400).json({
          accepted: false,
          reason: "Invalid rebirth progression step."
        });
        return;
      }
      if (next.rebirthCount === prev.rebirthCount + 1) {
        if (isMaxRebirthLevel(prev.rebirthCount, effectiveMaxRebirth)) {
          res.status(400).json({
            accepted: false,
            reason: part2Released ? "MAX REBIRTH reached (Level 15). More rebirths coming soon!" : "Rebirths 11\u201315 unlock on December 31, 2026 at 00:00 Botswana time."
          });
          return;
        }
        const required = getNextRebirthThreshold(prev.rebirthCount, effectiveMaxRebirth);
        if (prev.balance < required) {
          res.status(400).json({
            accepted: false,
            reason: "Insufficient money to rebirth."
          });
          return;
        }
      }
      const elapsedSeconds = Math.max(1, (now - prev.lastSavedAtMs) / 1e3);
      maxAllowedDelta = computeMaxPlausibleEarningsDelta(prev, next, elapsedSeconds);
      const delta = next.lifetimeEarnings - prev.lifetimeEarnings;
      if (delta > maxAllowedDelta) {
        const isOwner = await isAuthorizedOwner(tokenUser);
        if (!isOwner) {
          res.status(400).json({
            accepted: false,
            reason: "Earnings increased faster than permitted by game rules."
          });
          return;
        }
      }
    }
    const receiptBody = {
      accepted: true,
      maxAllowedDelta: Math.round(maxAllowedDelta * 100) / 100,
      serverTimeMs: now
    };
    res.json({
      ...receiptBody,
      signature: signReceipt(receiptBody)
    });
  });
  app.post("/api/coins/equip", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Please sign in to equip coins." });
      return;
    }
    const body = req.body;
    const coinId = typeof body?.coinId === "string" ? body.coinId.trim() : "";
    if (!coinId || !VALID_COIN_IDS.has(coinId)) {
      res.status(400).json({ ok: false, reason: "Invalid or unknown coin ID." });
      return;
    }
    const coinDef = getCoinById(coinId);
    const serverTimeMs = Date.now();
    if (coinDef.part2Only && !isNewYearPart2Released(serverTimeMs)) {
      res.status(403).json({
        ok: false,
        reason: `${coinDef.name} unlocks with New Year's Part 2 on December 31, 2026 (00:00 Botswana time).`
      });
      return;
    }
    const uid = tokenUser.uid;
    const [playerRes, eventRes, lbRes, gameCfgRes] = await Promise.all([
      fsGetDoc(`players/${uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${uid}`, bearerToken).catch(() => ({
        exists: false,
        data: null,
        updateTime: void 0
      })),
      fsGetDoc(`leaderboard/${uid}`, bearerToken).catch(() => ({
        exists: false,
        data: null,
        updateTime: void 0
      })),
      fsGetDoc("gameConfig/global").catch(() => ({
        exists: false,
        data: null
      }))
    ]);
    if (playerRes.errorStatus === 403) {
      res.status(403).json({ ok: false, reason: "You do not have permission to update this account." });
      return;
    }
    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: "Player save not found. Please refresh and try again." });
      return;
    }
    const playerData = playerRes.data;
    const username = typeof playerData.username === "string" && playerData.username.length >= 3 ? playerData.username : `Player_${uid.slice(0, 6)}`;
    const playerOwnedCoins = Array.isArray(playerData.ownedCoinIds) ? Array.from(new Set(playerData.ownedCoinIds.map(String).filter((id) => VALID_COIN_IDS.has(id)))) : ["bronze_starter"];
    if (!playerOwnedCoins.includes("bronze_starter")) {
      playerOwnedCoins.unshift("bronze_starter");
    }
    const eventProgress = parseEventProgressDoc(uid, username, eventRes.data);
    const ownedInPlayer = playerOwnedCoins.includes(coinId);
    const ownedInEvent = EVENT_COIN_IDS.has(coinId) && eventProgress.ownedEventCoinIds.includes(coinId);
    if (!ownedInPlayer && !ownedInEvent) {
      res.status(403).json({
        ok: false,
        reason: `You don't own ${coinDef.name} yet.`
      });
      return;
    }
    const nextOwnedCoins = [...playerOwnedCoins];
    let reconciledFromEvent = false;
    if (!ownedInPlayer && ownedInEvent) {
      if (nextOwnedCoins.length >= 30) {
        res.status(400).json({
          ok: false,
          reason: `Could not add ${coinDef.name} to your inventory because the coin slot limit (30) is full.`
        });
        return;
      }
      nextOwnedCoins.push(coinId);
      reconciledFromEvent = true;
    }
    const cfgData = gameCfgRes.exists ? gameCfgRes.data : null;
    const activeEventMult = cfgData?.eventActive === true && typeof cfgData.eventMultiplier === "number" && Number.isFinite(cfgData.eventMultiplier) && cfgData.eventMultiplier >= 1 && cfgData.eventMultiplier <= 10 ? cfgData.eventMultiplier : 1;
    const activeTempBoostMult = getActiveTempBoostMultiplier(eventProgress, serverTimeMs);
    const mpsUpgradeLevels = playerData.mpsUpgradeLevels && typeof playerData.mpsUpgradeLevels === "object" ? playerData.mpsUpgradeLevels : {};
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
        hasDoubleMoney: playerData.hasDoubleMoney === true
      },
      activeEventMult,
      activeTempBoostMult
    );
    const writes = [
      {
        update: {
          name: getFirestoreDocName(`players/${uid}`),
          fields: toFsFields({
            ownedCoinIds: nextOwnedCoins,
            equippedCoinId: coinId,
            moneyPerSecond: nextMps
          })
        },
        updateMask: { fieldPaths: ["ownedCoinIds", "equippedCoinId", "moneyPerSecond"] },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { updateTime: playerRes.updateTime }
      }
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
            isVerifiedOwner
          })
        },
        updateMask: {
          fieldPaths: [
            "username",
            "lifetimeEarnings",
            "maxLifetimeEarnings",
            "moneyPerSecond",
            "rebirthCount",
            "equippedCoinId",
            "coinsOwned",
            "isVerifiedOwner"
          ]
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { updateTime: lbRes.updateTime }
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
            isVerifiedOwner
          })
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { exists: false }
      });
    }
    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      console.error("[coin-equip-commit-error]", commitRes.status, uid, commitRes.errorText?.slice(0, 300));
      if (commitRes.status === 409) {
        res.status(409).json({
          ok: false,
          code: "conflict",
          reason: "Your account updated at the same time. Please try equipping again."
        });
        return;
      }
      if (commitRes.status === 403) {
        res.status(403).json({
          ok: false,
          code: "permission_denied",
          reason: `Could not save ${coinDef.name} due to account permissions. Please refresh or sign back in.`
        });
        return;
      }
      res.status(500).json({
        ok: false,
        code: "commit_failed",
        reason: `Failed to equip ${coinDef.name}. Please try again.`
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
      serverTimeMs
    });
  });
  app.post("/api/rebirth", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Please sign in to rebirth." });
      return;
    }
    const body = req.body;
    const hasExpected = body !== void 0 && body.expectedCurrentRebirthCount !== void 0 && body.expectedCurrentRebirthCount !== null;
    const expectedRebirthCount = hasExpected ? Math.floor(Number(body.expectedCurrentRebirthCount)) : null;
    if (hasExpected && (expectedRebirthCount === null || !Number.isInteger(expectedRebirthCount) || expectedRebirthCount < 0 || expectedRebirthCount > MAX_REBIRTH_LEVEL + 100)) {
      res.status(400).json({ ok: false, reason: "Invalid rebirth request." });
      return;
    }
    const uid = tokenUser.uid;
    if (rebirthInFlightUids.has(uid)) {
      res.status(409).json({
        ok: false,
        code: "rebirth_in_progress",
        reason: "A rebirth is already being processed. Please wait."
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
          data: null,
          updateTime: void 0
        }))
      ]);
      if (playerRes.errorStatus === 403) {
        res.status(403).json({
          ok: false,
          reason: "You do not have permission to rebirth this account."
        });
        return;
      }
      if (playerRes.errorStatus && playerRes.errorStatus !== 404) {
        const status = playerRes.errorStatus === 504 ? 504 : 503;
        res.status(status).json({
          ok: false,
          code: status === 504 ? "timeout" : "upstream_unavailable",
          reason: "Could not reach the save database to verify rebirth. No progress was lost."
        });
        return;
      }
      if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
        res.status(404).json({
          ok: false,
          reason: "Player save not found. Please refresh and try again."
        });
        return;
      }
      const playerData = playerRes.data;
      const currentRebirthCount = Math.max(0, Math.floor(Number(playerData.rebirthCount || 0)));
      if (expectedRebirthCount !== null && expectedRebirthCount !== currentRebirthCount) {
        res.status(409).json({
          ok: false,
          code: "already_rebirthed",
          reason: "Your rebirth level already changed. Please refresh and try again.",
          rebirthCount: currentRebirthCount,
          rebirthMultiplier: getRebirthMultiplier(currentRebirthCount)
        });
        return;
      }
      if (isMaxRebirthLevel(currentRebirthCount, effectiveMaxRebirth)) {
        res.status(400).json({
          ok: false,
          code: "max_rebirth",
          reason: part2Released ? "MAX REBIRTH reached (Level 15 \xB7 x16 EVERYTHING). More rebirths coming soon!" : "MAX REBIRTH reached (Level 10 \xB7 x11 EVERYTHING). Rebirths 11\u201315 unlock Dec 31, 2026 (00:00 Botswana time)!",
          rebirthCount: currentRebirthCount,
          rebirthMultiplier: getRebirthMultiplier(currentRebirthCount),
          maxRebirthLevel: effectiveMaxRebirth
        });
        return;
      }
      const nextTier = getNextRebirthTier(currentRebirthCount, effectiveMaxRebirth);
      if (!nextTier) {
        res.status(400).json({
          ok: false,
          code: "max_rebirth",
          reason: part2Released ? "MAX REBIRTH reached (Level 15 \xB7 x16 EVERYTHING). More rebirths coming soon!" : "MAX REBIRTH reached (Level 10 \xB7 x11 EVERYTHING). Rebirths 11\u201315 unlock Dec 31, 2026 (00:00 Botswana time)!",
          maxRebirthLevel: effectiveMaxRebirth
        });
        return;
      }
      const serverBalance = Math.max(0, Number(playerData.balance || 0));
      if (!Number.isFinite(serverBalance) || serverBalance < nextTier.requiredMoney) {
        const missing = Math.max(0, nextTier.requiredMoney - serverBalance);
        res.status(400).json({
          ok: false,
          code: "insufficient_money",
          reason: `Insufficient money to rebirth. You still need $${missing.toLocaleString("en-US", { maximumFractionDigits: 2 })}.`,
          requiredMoney: nextTier.requiredMoney,
          currentBalance: serverBalance
        });
        return;
      }
      const nextRebirthCount = nextTier.level;
      const nextRebirthMult = nextTier.multiplier;
      const username = typeof playerData.username === "string" && playerData.username.length >= 3 ? playerData.username : `Player_${uid.slice(0, 6)}`;
      const lifetimeEarnings = Math.max(0, Number(playerData.lifetimeEarnings || 0));
      const maxLifetimeEarnings = Math.max(
        lifetimeEarnings,
        serverBalance,
        Number(playerData.maxLifetimeEarnings || 0)
      );
      const ownedCoinIds = Array.isArray(playerData.ownedCoinIds) ? Array.from(new Set(playerData.ownedCoinIds.map(String))) : ["bronze_starter"];
      const equippedCoinId = typeof playerData.equippedCoinId === "string" && ownedCoinIds.includes(playerData.equippedCoinId) ? playerData.equippedCoinId : ownedCoinIds[0] || "bronze_starter";
      const isVerifiedOwner = playerData.isVerifiedOwner === true;
      const nextMps = 0;
      const writes = [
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
              lastSavedAtMs: serverTimeMs
            })
          },
          updateMask: {
            fieldPaths: [
              "balance",
              "runEarnings",
              "clickUpgradeLevels",
              "mpsUpgradeLevels",
              "rebirthCount",
              "moneyPerSecond",
              "maxLifetimeEarnings",
              "lastSavedAtMs"
            ]
          },
          updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
          currentDocument: { updateTime: playerRes.updateTime }
        }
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
              isVerifiedOwner
            })
          },
          updateMask: {
            fieldPaths: [
              "username",
              "lifetimeEarnings",
              "maxLifetimeEarnings",
              "moneyPerSecond",
              "rebirthCount",
              "equippedCoinId",
              "coinsOwned",
              "isVerifiedOwner"
            ]
          },
          updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
          currentDocument: { updateTime: lbRes.updateTime }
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
              isVerifiedOwner
            })
          },
          updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
          currentDocument: { exists: false }
        });
      }
      const commitRes = await fsCommitWrites(writes, bearerToken);
      if (!commitRes.ok) {
        console.error("[rebirth-commit-error]", commitRes.status, uid, commitRes.errorText?.slice(0, 300));
        if (commitRes.status === 409) {
          res.status(409).json({
            ok: false,
            code: "conflict",
            reason: "Your account updated at the same time. Please try rebirthing again."
          });
          return;
        }
        if (commitRes.status === 403) {
          res.status(403).json({
            ok: false,
            code: "permission_denied",
            reason: "Could not complete rebirth due to account permissions. Please refresh or sign back in."
          });
          return;
        }
        if (commitRes.status === 503 || commitRes.status === 504) {
          res.status(commitRes.status).json({
            ok: false,
            code: commitRes.status === 504 ? "timeout" : "upstream_unavailable",
            reason: "Cloud save service timed out during rebirth. No progress was lost."
          });
          return;
        }
        res.status(500).json({
          ok: false,
          code: "commit_failed",
          reason: "Rebirth failed to save. No progress was lost."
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
        serverTimeMs
      });
    } finally {
      rebirthInFlightUids.delete(uid);
    }
  });
  app.post("/api/save-progress", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, code: "unauthenticated", reason: "Please sign in to save progress." });
      return;
    }
    const uid = tokenUser.uid;
    const body = req.body;
    if (typeof body?.ownerId !== "string" || body.ownerId !== uid) {
      res.status(403).json({ ok: false, code: "uid_mismatch", reason: "Account UID mismatch on save." });
      return;
    }
    const saveTxId = typeof body.saveTxId === "string" ? body.saveTxId.trim() : "";
    if (saveTxId && !SAFE_TX_ID_REGEX.test(saveTxId)) {
      res.status(400).json({ ok: false, code: "invalid_tx", reason: "Invalid save transaction ID." });
      return;
    }
    const cacheKey = saveTxId ? `${uid}:${saveTxId}` : "";
    const nowMs = Date.now();
    if (cacheKey) {
      const cached = recentSaveTxCache.get(cacheKey);
      if (cached && cached.expiresAtMs > nowMs) {
        res.json({ ...cached.payload, deduplicated: true });
        return;
      }
    }
    if (!isValidSnapshot(body.next)) {
      res.status(400).json({ ok: false, code: "invalid_payload", reason: "Invalid progress save payload." });
      return;
    }
    const rawNext = body.next;
    const rawBase = body.base && typeof body.base === "object" && isValidSnapshot(body.base) ? body.base : null;
    if (saveInFlightUids.has(uid) || rebirthInFlightUids.has(uid)) {
      res.status(409).json({
        ok: false,
        code: "conflict",
        reason: "Another save is finishing \u2014 retrying shortly."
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
            data: null,
            updateTime: void 0
          })),
          fsGetDoc(`newYearEvent/${uid}`, bearerToken).catch(() => ({
            exists: false,
            data: null,
            updateTime: void 0
          }))
        ]);
        if (playerRes.errorStatus === 401) {
          res.status(401).json({
            ok: false,
            code: "unauthenticated",
            reason: "Your session token expired. Refreshing session..."
          });
          return;
        }
        if (playerRes.errorStatus === 403) {
          console.error("[save-progress-get-403]", uid, playerRes.errorText?.slice(0, 300));
          res.status(403).json({
            ok: false,
            code: "permission_denied",
            firebaseCode: "PERMISSION_DENIED",
            reason: "Permission denied while reading account save."
          });
          return;
        }
        if (playerRes.errorStatus && playerRes.errorStatus !== 404) {
          const status = playerRes.errorStatus === 504 ? 504 : 503;
          res.status(status).json({
            ok: false,
            code: status === 504 ? "timeout" : "upstream_unavailable",
            reason: "Save failed \u2014 retrying..."
          });
          return;
        }
        if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
          res.status(404).json({
            ok: false,
            code: "not_initialized",
            reason: "Cloud save document is not initialized yet."
          });
          return;
        }
        const sData = playerRes.data;
        const lData = lbRes.exists && lbRes.data ? lbRes.data : null;
        const serverTimeMs = Date.now();
        const serverUsername = typeof sData.username === "string" && sData.username.length >= 3 ? sData.username : `Player_${uid.slice(0, 6)}`;
        const transientOwnerPreserved = !ownerResolution.ok && tokenUser.emailVerified && tokenUser.email === AUTHORIZED_OWNER_EMAIL && sData.isVerifiedOwner === true && serverUsername === "junior_owner";
        const effectiveOwnerSession = ownerSession || transientOwnerPreserved;
        const finalIsVerifiedOwner = effectiveOwnerSession && (sData.isVerifiedOwner === true || serverUsername.toLowerCase() === "junior_owner");
        const finalUsername = finalIsVerifiedOwner && serverUsername.toLowerCase() === "junior_owner" ? "junior_owner" : serverUsername;
        const serverHasDoubleMoney = sData.hasDoubleMoney === true;
        const serverPremiumPurchases = Array.isArray(sData.premiumPurchases) ? Array.from(new Set(sData.premiumPurchases.map(String))) : [];
        const rawServerOwnedList = Array.isArray(sData.ownedCoinIds) ? sData.ownedCoinIds.map(String) : [];
        const serverOwnedCoins = Array.from(
          new Set(rawServerOwnedList.filter((id) => VALID_COIN_IDS.has(id)))
        );
        if (!serverOwnedCoins.includes("bronze_starter")) {
          serverOwnedCoins.unshift("bronze_starter");
        }
        const eventProgress = parseEventProgressDoc(uid, finalUsername, eventRes.data);
        const part2Released = isNewYearPart2Released(serverTimeMs);
        const isReleasedCoinId = (id) => part2Released || getCoinById(id).part2Only !== true;
        const serverEventCoins = eventProgress.ownedEventCoinIds.filter(
          (id) => EVENT_COIN_IDS.has(id) && isReleasedCoinId(id)
        );
        const protectedServerCoins = /* @__PURE__ */ new Set([
          ...serverOwnedCoins.filter(
            (id) => (PREMIUM_COIN_ID_SET.has(id) || EVENT_COIN_IDS.has(id)) && isReleasedCoinId(id)
          ),
          ...serverEventCoins
        ]);
        const rawServerBalance = typeof sData.balance === "number" && Number.isFinite(sData.balance) ? Math.max(0, sData.balance) : 0;
        const rawServerRun = typeof sData.runEarnings === "number" && Number.isFinite(sData.runEarnings) ? Math.max(0, sData.runEarnings) : 0;
        const rawServerLifetime = typeof sData.lifetimeEarnings === "number" && Number.isFinite(sData.lifetimeEarnings) ? Math.max(0, sData.lifetimeEarnings) : 0;
        const rawServerMaxLifetime = typeof sData.maxLifetimeEarnings === "number" && Number.isFinite(sData.maxLifetimeEarnings) ? Math.max(0, sData.maxLifetimeEarnings) : 0;
        const rawLbLifetime = lData && typeof lData.lifetimeEarnings === "number" && Number.isFinite(lData.lifetimeEarnings) ? Math.max(0, lData.lifetimeEarnings) : 0;
        const rawLbMaxLifetime = lData && typeof lData.maxLifetimeEarnings === "number" && Number.isFinite(lData.maxLifetimeEarnings) ? Math.max(0, lData.maxLifetimeEarnings) : 0;
        const serverBalance = rawServerBalance;
        const serverRun = rawServerRun;
        const monotonicLifetimeFloor = effectiveOwnerSession ? Math.max(rawServerLifetime, rawServerRun) : Math.max(rawServerLifetime, rawLbLifetime, rawServerRun);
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
        const serverEquippedCoin = typeof sData.equippedCoinId === "string" && serverOwnedCoins.includes(sData.equippedCoinId) ? sData.equippedCoinId : "bronze_starter";
        const serverClaimedAchs = Array.isArray(sData.claimedAchievementIds) ? Array.from(
          new Set(
            sData.claimedAchievementIds.map(String).filter((id) => id.length > 0 && id.length <= 60)
          )
        ).slice(0, 50) : [];
        const serverLoginStreak = Math.max(0, Math.min(36500, Math.floor(Number(sData.loginStreak || 0))));
        const serverLastDailyDate = typeof sData.lastDailyClaimDate === "string" && /^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(sData.lastDailyClaimDate) ? sData.lastDailyClaimDate : "";
        const serverLastSavedAtMs = Math.max(
          16e11,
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
        const clientNextRebirth = Math.max(0, Math.min(1e4, Math.floor(Number(rawNext.rebirthCount || 0))));
        const clientClickLevels = sanitizeLevelMap(rawNext.clickUpgradeLevels);
        const clientMpsLevels = sanitizeLevelMap(rawNext.mpsUpgradeLevels);
        const clientRegularCoins = Array.isArray(rawNext.ownedCoinIds) ? rawNext.ownedCoinIds.map(String).filter(
          (id) => VALID_COIN_IDS.has(id) && !PREMIUM_COIN_ID_SET.has(id) && !EVENT_COIN_IDS.has(id) && isReleasedCoinId(id)
        ) : ["bronze_starter"];
        const clientClaimedAchs = Array.isArray(rawNext.claimedAchievementIds) ? rawNext.claimedAchievementIds.map(String).filter((id) => id.length > 0 && id.length <= 60) : [];
        const clientLoginStreak = Math.max(0, Math.min(36500, Math.floor(Number(rawNext.loginStreak || 0))));
        const clientLastDailyDate = typeof rawNext.lastDailyClaimDate === "string" && /^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/.test(rawNext.lastDailyClaimDate) ? rawNext.lastDailyClaimDate : "";
        if (clientNextLifetime + 0.01 < clientNextRun) {
          res.status(400).json({ ok: false, code: "invalid_payload", reason: "Lifetime earnings cannot be lower than run earnings." });
          return;
        }
        if (clientNextBalance > clientNextLifetime + 1) {
          res.status(400).json({ ok: false, code: "invalid_payload", reason: "Balance cannot exceed lifetime earnings." });
          return;
        }
        const activeTempBoostMult = getActiveTempBoostMultiplier(eventProgress, serverTimeMs);
        const serverSnapshotForDelta = {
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
          lastSavedAtMs: serverLastSavedAtMs
        };
        const elapsedSeconds = Math.max(1, (serverTimeMs - serverLastSavedAtMs) / 1e3);
        let finalBalance = clientNextBalance;
        let finalRun = clientNextRun;
        let finalLifetime = Math.max(monotonicLifetimeFloor, clientNextLifetime);
        let finalMaxLifetime = Math.max(serverMaxLifetime, clientNextMaxLifetime, finalLifetime);
        let finalClicks = Math.max(serverClicks, clientNextClicks);
        const finalRebirthCount = serverRebirthCount;
        let finalClickLevels = clientClickLevels;
        let finalMpsLevels = clientMpsLevels;
        let finalOwnedCoins = Array.from(
          /* @__PURE__ */ new Set(["bronze_starter", ...serverOwnedCoins, ...clientRegularCoins, ...protectedServerCoins])
        ).filter(isReleasedCoinId).slice(0, 30);
        let finalEquippedCoin = typeof rawNext.equippedCoinId === "string" && finalOwnedCoins.includes(rawNext.equippedCoinId) ? rawNext.equippedCoinId : serverEquippedCoin;
        if (!finalOwnedCoins.includes(finalEquippedCoin)) {
          finalEquippedCoin = finalOwnedCoins[0] || "bronze_starter";
        }
        const finalClaimedAchs = Array.from(
          /* @__PURE__ */ new Set([...serverClaimedAchs, ...clientClaimedAchs])
        ).slice(0, 50);
        const finalLoginStreak = Math.max(serverLoginStreak, clientLoginStreak);
        const finalLastDailyDate = clientLastDailyDate > serverLastDailyDate ? clientLastDailyDate : serverLastDailyDate;
        let mergedFromServer = false;
        if (serverRebirthCount > clientNextRebirth) {
          mergedFromServer = true;
          finalBalance = serverBalance;
          finalRun = serverRun;
          finalClickLevels = serverClickLevels;
          finalMpsLevels = serverMpsLevels;
          finalOwnedCoins = Array.from(/* @__PURE__ */ new Set(["bronze_starter", ...serverOwnedCoins, ...protectedServerCoins])).filter(isReleasedCoinId).slice(0, 30);
          finalEquippedCoin = finalOwnedCoins.includes(serverEquippedCoin) ? serverEquippedCoin : "bronze_starter";
          finalLifetime = Math.max(monotonicLifetimeFloor, finalRun, clientNextLifetime);
          finalMaxLifetime = Math.max(serverMaxLifetime, finalLifetime, clientNextMaxLifetime);
          finalClicks = Math.max(serverClicks, clientNextClicks);
        } else if (rawBase && serverLastSavedAtMs > Math.floor(Number(rawBase.lastSavedAtMs || 0)) + 1e3) {
          mergedFromServer = true;
          const baseLifetime = Math.max(0, Number(rawBase.lifetimeEarnings || 0));
          const baseClicks = Math.max(0, Math.floor(Number(rawBase.totalClicks || 0)));
          const baseClickMap = sanitizeLevelMap(rawBase.clickUpgradeLevels);
          const baseMpsMap = sanitizeLevelMap(rawBase.mpsUpgradeLevels);
          const baseCoins = Array.isArray(rawBase.ownedCoinIds) ? rawBase.ownedCoinIds.map(String) : [];
          const clientBoughtCoins = clientRegularCoins.some(
            (id) => !baseCoins.includes(id) && !serverOwnedCoins.includes(id)
          );
          const clientUpgraded = Object.entries(clientClickLevels).some(([k, v]) => v > (baseClickMap[k] || 0)) || Object.entries(clientMpsLevels).some(([k, v]) => v > (baseMpsMap[k] || 0));
          const earnedDelta = Math.max(0, clientNextLifetime - baseLifetime);
          const clicksDelta = Math.max(0, clientNextClicks - baseClicks);
          finalClickLevels = serverClickLevels;
          finalMpsLevels = serverMpsLevels;
          finalOwnedCoins = Array.from(/* @__PURE__ */ new Set(["bronze_starter", ...serverOwnedCoins, ...protectedServerCoins])).filter(isReleasedCoinId).slice(0, 30);
          finalEquippedCoin = finalOwnedCoins.includes(serverEquippedCoin) ? serverEquippedCoin : "bronze_starter";
          if (!clientBoughtCoins && !clientUpgraded && earnedDelta > 0) {
            const maxDelta = computeMaxPlausibleEarningsDelta(
              serverSnapshotForDelta,
              {
                clickUpgradeLevels: serverClickLevels,
                mpsUpgradeLevels: serverMpsLevels,
                ownedCoinIds: finalOwnedCoins,
                equippedCoinId: finalEquippedCoin,
                rebirthCount: finalRebirthCount,
                hasDoubleMoney: serverHasDoubleMoney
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
              hasDoubleMoney: serverHasDoubleMoney
            },
            elapsedSeconds
          );
          const delta = Math.max(0, finalLifetime - monotonicLifetimeFloor);
          if (delta > maxAllowedDelta && !effectiveOwnerSession) {
            console.warn("[save-progress-rate-exceeded]", uid, {
              delta,
              maxAllowedDelta,
              elapsedSeconds
            });
            res.status(400).json({
              ok: false,
              code: "rate_exceeded",
              reason: "Earnings increased faster than permitted by game rules."
            });
            return;
          }
        }
        finalRun = Math.min(finalLifetime, Math.max(0, finalRun));
        const finalMps = getEffectiveMps(
          {
            mpsUpgradeLevels: finalMpsLevels,
            equippedCoinId: finalEquippedCoin,
            rebirthCount: finalRebirthCount,
            hasDoubleMoney: serverHasDoubleMoney
          },
          cfg.eventActive ? cfg.eventMultiplier : 1,
          activeTempBoostMult
        );
        const changedPlayerData = {};
        if (sData.username === void 0 || finalUsername !== sData.username) {
          changedPlayerData.username = finalUsername;
        }
        if (sData.isVerifiedOwner === void 0 || finalIsVerifiedOwner !== (sData.isVerifiedOwner === true)) {
          changedPlayerData.isVerifiedOwner = finalIsVerifiedOwner;
        }
        if (sData.balance === void 0 || finalBalance !== rawServerBalance) {
          changedPlayerData.balance = finalBalance;
        }
        if (sData.lifetimeEarnings === void 0 || finalLifetime !== rawServerLifetime) {
          changedPlayerData.lifetimeEarnings = finalLifetime;
        }
        if (sData.maxLifetimeEarnings === void 0 || finalMaxLifetime !== rawServerMaxLifetime) {
          changedPlayerData.maxLifetimeEarnings = finalMaxLifetime;
        }
        if (sData.moneyPerSecond === void 0 || typeof sData.moneyPerSecond !== "number" || finalMps !== sData.moneyPerSecond) {
          changedPlayerData.moneyPerSecond = finalMps;
        }
        if (sData.runEarnings === void 0 || finalRun !== rawServerRun) {
          changedPlayerData.runEarnings = finalRun;
        }
        if (sData.totalClicks === void 0 || finalClicks !== sData.totalClicks) {
          changedPlayerData.totalClicks = finalClicks;
        }
        if (sData.clickUpgradeLevels === void 0 || !mapsEqual(finalClickLevels, sanitizeLevelMap(sData.clickUpgradeLevels))) {
          changedPlayerData.clickUpgradeLevels = finalClickLevels;
        }
        if (sData.mpsUpgradeLevels === void 0 || !mapsEqual(finalMpsLevels, sanitizeLevelMap(sData.mpsUpgradeLevels))) {
          changedPlayerData.mpsUpgradeLevels = finalMpsLevels;
        }
        if (!Array.isArray(sData.ownedCoinIds) || !arraysEqual(finalOwnedCoins, rawServerOwnedList)) {
          changedPlayerData.ownedCoinIds = finalOwnedCoins;
        }
        if (sData.equippedCoinId === void 0 || finalEquippedCoin !== sData.equippedCoinId) {
          changedPlayerData.equippedCoinId = finalEquippedCoin;
        }
        if (!Array.isArray(sData.claimedAchievementIds) || !arraysEqual(finalClaimedAchs, sData.claimedAchievementIds.map(String))) {
          changedPlayerData.claimedAchievementIds = finalClaimedAchs;
        }
        if (sData.rebirthCount === void 0 || finalRebirthCount !== sData.rebirthCount) {
          changedPlayerData.rebirthCount = finalRebirthCount;
        }
        if (sData.loginStreak === void 0 || finalLoginStreak !== sData.loginStreak) {
          changedPlayerData.loginStreak = finalLoginStreak;
        }
        if (sData.lastDailyClaimDate === void 0 || finalLastDailyDate !== sData.lastDailyClaimDate) {
          changedPlayerData.lastDailyClaimDate = finalLastDailyDate;
        }
        const desiredLb = {
          username: finalUsername,
          lifetimeEarnings: finalLifetime,
          maxLifetimeEarnings: finalMaxLifetime,
          moneyPerSecond: finalMps,
          rebirthCount: finalRebirthCount,
          equippedCoinId: finalEquippedCoin,
          coinsOwned: Math.max(1, finalOwnedCoins.length),
          isVerifiedOwner: finalIsVerifiedOwner
        };
        const changedLbData = {};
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
          if (lData.isVerifiedOwner === true !== finalIsVerifiedOwner) {
            changedLbData.isVerifiedOwner = finalIsVerifiedOwner;
          }
          needLbWrite = Object.keys(changedLbData).length > 0;
        }
        const playerDirtyKeys = Object.keys(changedPlayerData);
        const hasChanges = playerDirtyKeys.length > 0 || needLbWrite;
        if (hasChanges) {
          changedPlayerData.lastSavedAtMs = serverTimeMs;
          const playerFieldPaths = Object.keys(changedPlayerData);
          const writes = [
            {
              update: {
                name: getFirestoreDocName(`players/${uid}`),
                fields: toFsFields(changedPlayerData)
              },
              updateMask: { fieldPaths: playerFieldPaths },
              updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
              currentDocument: { updateTime: playerRes.updateTime }
            }
          ];
          if (needLbWrite) {
            if (lbRes.exists && lbRes.updateTime) {
              writes.push({
                update: {
                  name: getFirestoreDocName(`leaderboard/${uid}`),
                  fields: toFsFields(changedLbData)
                },
                updateMask: { fieldPaths: Object.keys(changedLbData) },
                updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
                currentDocument: { updateTime: lbRes.updateTime }
              });
            } else {
              writes.push({
                update: {
                  name: getFirestoreDocName(`leaderboard/${uid}`),
                  fields: toFsFields({ userId: uid, ...desiredLb })
                },
                updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
                currentDocument: { exists: false }
              });
            }
          }
          const commitRes = await fsCommitWrites(writes, bearerToken);
          if (!commitRes.ok) {
            if (commitRes.status === 409 && attempt < 2) {
              console.warn("[save-progress-cas-retry]", uid, "attempt", attempt + 1);
              continue;
            }
            console.error(
              "[save-progress-commit-error]",
              commitRes.status,
              uid,
              commitRes.errorText?.slice(0, 320)
            );
            if (commitRes.status === 401) {
              res.status(401).json({
                ok: false,
                code: "unauthenticated",
                firebaseCode: "UNAUTHENTICATED",
                reason: "Session expired. Refreshing authentication..."
              });
              return;
            }
            if (commitRes.status === 409) {
              res.status(409).json({
                ok: false,
                code: "conflict",
                firebaseCode: "ABORTED",
                reason: "Your account was updated simultaneously. Retrying with latest state."
              });
              return;
            }
            if (commitRes.status === 403) {
              res.status(403).json({
                ok: false,
                code: "permission_denied",
                firebaseCode: "PERMISSION_DENIED",
                reason: "Could not save progress due to account permissions. Please refresh or sign back in."
              });
              return;
            }
            res.status(500).json({
              ok: false,
              code: "commit_failed",
              reason: "Cloud save failed temporarily. Your progress is queued to retry."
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
          createdAtMs: typeof sData.createdAt === "number" && Number.isFinite(sData.createdAt) ? sData.createdAt : serverTimeMs
        };
        const responsePayload = {
          ok: true,
          noop: !hasChanges,
          mergedFromServer,
          saved: savedSnapshot,
          moneyPerSecond: finalMps,
          serverTimeMs
        };
        if (cacheKey) {
          if (recentSaveTxCache.size > 4e3) {
            for (const [k, v] of recentSaveTxCache.entries()) {
              if (v.expiresAtMs <= nowMs) recentSaveTxCache.delete(k);
            }
          }
          recentSaveTxCache.set(cacheKey, {
            expiresAtMs: nowMs + 12e4,
            payload: responsePayload
          });
        }
        res.json(responsePayload);
        return;
      }
    } finally {
      saveInFlightUids.delete(uid);
    }
  });
  app.get("/api/event/status", async (_req, res) => {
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
      fireworksPerCycle: FIREWORKS_PER_CLICK_CYCLE
    });
  });
  app.post("/api/event/clicks/record", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, accepted: false, reason: "Please sign in to earn Fireworks." });
      return;
    }
    const body = req.body;
    const rawDelta = Math.floor(Number(body?.clicksDelta));
    const batchId = typeof body?.batchId === "string" ? body.batchId.trim() : "";
    if (!Number.isFinite(rawDelta) || rawDelta < 1 || rawDelta > 120) {
      res.status(400).json({ ok: false, accepted: false, reason: "Invalid click batch size." });
      return;
    }
    if (!SAFE_TX_ID_REGEX.test(batchId)) {
      res.status(400).json({ ok: false, accepted: false, reason: "Invalid click batch identifier." });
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
        serverTimeMs
      });
      return;
    }
    const rate = clickRateTracker.get(tokenUser.uid);
    let acceptedDelta = rawDelta;
    let flaggedSuspicious = false;
    if (!rate || serverTimeMs - rate.windowStartMs > 2e3) {
      clickRateTracker.set(tokenUser.uid, { windowStartMs: serverTimeMs, countInWindow: rawDelta });
    } else {
      const nextWindowCount = rate.countInWindow + rawDelta;
      if (nextWindowCount > 80) {
        acceptedDelta = Math.max(0, 80 - rate.countInWindow);
        flaggedSuspicious = true;
      }
      rate.countInWindow = Math.min(80, nextWindowCount);
    }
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
        serverTimeMs
      });
      return;
    }
    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken)
    ]);
    if (!playerRes.exists || !playerRes.data) {
      res.status(404).json({ ok: false, accepted: false, reason: "Player profile not initialized yet." });
      return;
    }
    const username = typeof playerRes.data.username === "string" && playerRes.data.username.length >= 3 ? playerRes.data.username : `Player_${tokenUser.uid.slice(0, 6)}`;
    if (flaggedSuspicious && acceptedDelta === 0) {
      const flagId = `flag_${crypto2.randomBytes(8).toString("hex")}`;
      await fsCommitWrites(
        [
          buildEventTxFsWrite({
            id: flagId,
            userId: tokenUser.uid,
            username,
            txType: "suspicious_flag",
            rewardId: "click_rate_exceeded",
            label: `High click velocity burst (${rawDelta} clicks in <2s)`,
            fireworksDelta: 0,
            moneyDelta: 0,
            coinId: "",
            serverTimeMs
          })
        ],
        bearerToken
      ).catch(() => null);
      const progress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
      res.status(429).json({
        ok: false,
        accepted: false,
        reason: "Clicking too fast \u2014 please wait a moment and continue.",
        eventProgress: progress,
        serverTimeMs
      });
      return;
    }
    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const nextClicks = currentProgress.validatedEventClicks + acceptedDelta;
    const prevCycles = currentProgress.rewardedClickCycles;
    const nextCycles = Math.floor(nextClicks / CLICKS_PER_FIREWORKS_REWARD);
    const awardedCycles = Math.max(0, nextCycles - prevCycles);
    const awardedFireworks = awardedCycles * FIREWORKS_PER_CLICK_CYCLE;
    const updatedProgress = {
      ...currentProgress,
      username,
      validatedEventClicks: nextClicks,
      rewardedClickCycles: Math.max(prevCycles, nextCycles),
      fireworksBalance: currentProgress.fireworksBalance + awardedFireworks,
      totalFireworksEarned: currentProgress.totalFireworksEarned + awardedFireworks,
      lastClickRecordedAtMs: serverTimeMs,
      updatedAtMs: serverTimeMs
    };
    const writes = [
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress)
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: eventRes.exists && eventRes.updateTime ? { updateTime: eventRes.updateTime } : { exists: false }
      },
      buildEventTxFsWrite({
        id: batchId,
        userId: tokenUser.uid,
        username,
        txType: awardedFireworks > 0 ? "click_reward" : "suspicious_flag",
        rewardId: awardedFireworks > 0 ? "clicks_250_reward" : flaggedSuspicious ? "click_rate_capped" : "click_batch",
        label: awardedFireworks > 0 ? `${awardedCycles * CLICKS_PER_FIREWORKS_REWARD} clicks milestone (+${awardedFireworks} Fireworks)` : flaggedSuspicious ? `Click batch capped from ${rawDelta} to ${acceptedDelta}` : `Validated ${acceptedDelta} event clicks`,
        fireworksDelta: awardedFireworks,
        moneyDelta: 0,
        coinId: "",
        serverTimeMs
      })
    ];
    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, accepted: false, reason: "Concurrent update \u2014 retrying shortly." });
        return;
      }
      console.error("[event-clicks-commit-error]", commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, accepted: false, reason: "Could not save event clicks right now." });
      return;
    }
    res.json({
      ok: true,
      accepted: true,
      acceptedClicks: acceptedDelta,
      awardedCycles,
      awardedFireworks,
      eventProgress: updatedProgress,
      serverTimeMs
    });
  });
  app.post("/api/event/wheel/spin", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Please sign in to spin the New Year\u2019s Wheel." });
      return;
    }
    const body = req.body;
    const spinId = typeof body?.spinId === "string" ? body.spinId.trim() : "";
    if (!SAFE_TX_ID_REGEX.test(spinId)) {
      res.status(400).json({ ok: false, reason: "Invalid wheel spin request ID." });
      return;
    }
    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    if (!isNewYearEventLive(config, serverTimeMs)) {
      res.status(403).json({
        ok: false,
        eventEnded: true,
        reason: "The New Year's Fireworks Festival has ended. Wheel spins are closed.",
        serverTimeMs
      });
      return;
    }
    const existingSpinTx = await fsGetDoc(`eventTransactions/${spinId}`, bearerToken);
    if (existingSpinTx.exists) {
      res.status(409).json({ ok: false, reason: "This spin has already been processed." });
      return;
    }
    const lastSpinReq = spinCooldownMap.get(tokenUser.uid) || 0;
    if (serverTimeMs - lastSpinReq < 1200) {
      res.status(429).json({ ok: false, reason: "Please wait a second before spinning again." });
      return;
    }
    spinCooldownMap.set(tokenUser.uid, serverTimeMs);
    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken)
    ]);
    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: "Player save not found." });
      return;
    }
    const playerData = playerRes.data;
    const currentBalance = Math.max(0, Number(playerData.balance || 0));
    if (currentBalance < NEW_YEAR_WHEEL_COST) {
      res.status(400).json({
        ok: false,
        reason: "You need at least $1,000,000,000 to spin the New Year\u2019s Wheel.",
        balance: currentBalance
      });
      return;
    }
    const username = typeof playerData.username === "string" && playerData.username.length >= 3 ? playerData.username : `Player_${tokenUser.uid.slice(0, 6)}`;
    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const currentOwnedCoins = Array.isArray(playerData.ownedCoinIds) ? Array.from(new Set(playerData.ownedCoinIds.map(String))) : ["bronze_starter"];
    const part2Released = isNewYearPart2Released(serverTimeMs);
    const activeWheelRewards = getActiveWheelRewards(serverTimeMs);
    const roll = crypto2.randomInt(0, WHEEL_TOTAL_WEIGHT);
    const reward = selectWheelRewardFromRoll(roll, activeWheelRewards);
    const rewardIndex = activeWheelRewards.findIndex((r) => r.id === reward.id);
    const currentRun = Math.max(0, Number(playerData.runEarnings || 0));
    const currentLifetime = Math.max(currentRun, Number(playerData.lifetimeEarnings || 0));
    const currentMaxLifetime = Math.max(
      currentLifetime,
      currentBalance,
      Number(playerData.maxLifetimeEarnings || 0)
    );
    let nextBalance = Math.round((currentBalance - NEW_YEAR_WHEEL_COST) * 1e4) / 1e4;
    let nextRunEarnings = currentRun;
    let nextLifetimeEarnings = currentLifetime;
    let nextMaxLifetimeEarnings = currentMaxLifetime;
    let moneyDelta = -NEW_YEAR_WHEEL_COST;
    let fireworksDelta = 0;
    let coinAwarded = "";
    let alreadyOwned = false;
    const nextOwnedCoins = [...currentOwnedCoins];
    const nextOwnedEventCoins = [...currentProgress.ownedEventCoinIds];
    let nextBoostMult = currentProgress.activeBoostMultiplier;
    let nextBoostStartedAtMs = currentProgress.activeBoostStartedAtMs;
    let nextBoostExpiresAtMs = currentProgress.activeBoostExpiresAtMs;
    if (reward.kind === "money" && reward.moneyAmount) {
      nextBalance = Math.round((nextBalance + reward.moneyAmount) * 1e4) / 1e4;
      nextRunEarnings = Math.round((nextRunEarnings + reward.moneyAmount) * 1e4) / 1e4;
      nextLifetimeEarnings = Math.max(
        nextRunEarnings,
        Math.round((nextLifetimeEarnings + reward.moneyAmount) * 1e4) / 1e4
      );
      nextMaxLifetimeEarnings = Math.max(
        nextMaxLifetimeEarnings,
        nextLifetimeEarnings,
        nextBalance
      );
      moneyDelta += reward.moneyAmount;
    } else if (reward.kind === "fireworks" && reward.fireworksAmount) {
      fireworksDelta = reward.fireworksAmount;
    } else if (reward.kind === "coin" && reward.coinId) {
      coinAwarded = reward.coinId;
      alreadyOwned = nextOwnedCoins.includes(reward.coinId) || nextOwnedEventCoins.includes(reward.coinId);
      if (!alreadyOwned) {
        if (nextOwnedCoins.length < 30) nextOwnedCoins.push(reward.coinId);
        nextOwnedEventCoins.push(reward.coinId);
      }
    } else if (reward.kind === "boost" && reward.boostMultiplier && reward.boostDurationMs) {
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
    const updatedProgress = {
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
      updatedAtMs: serverTimeMs
    };
    const playerUpdateFields = {
      balance: nextBalance,
      ownedCoinIds: nextOwnedCoins
    };
    const playerUpdateMask = ["balance", "ownedCoinIds"];
    if (nextRunEarnings !== currentRun) {
      playerUpdateFields.runEarnings = nextRunEarnings;
      playerUpdateMask.push("runEarnings");
    }
    if (nextLifetimeEarnings !== currentLifetime) {
      playerUpdateFields.lifetimeEarnings = nextLifetimeEarnings;
      playerUpdateMask.push("lifetimeEarnings");
    }
    if (nextMaxLifetimeEarnings !== currentMaxLifetime) {
      playerUpdateFields.maxLifetimeEarnings = nextMaxLifetimeEarnings;
      playerUpdateMask.push("maxLifetimeEarnings");
    }
    const writes = [
      {
        update: {
          name: getFirestoreDocName(`players/${tokenUser.uid}`),
          fields: toFsFields(playerUpdateFields)
        },
        updateMask: { fieldPaths: playerUpdateMask },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { updateTime: playerRes.updateTime }
      },
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress)
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: eventRes.exists && eventRes.updateTime ? { updateTime: eventRes.updateTime } : { exists: false }
      },
      buildEventTxFsWrite({
        id: spinId,
        userId: tokenUser.uid,
        username,
        txType: "wheel_spin",
        rewardId: reward.id,
        label: alreadyOwned ? `${reward.label} (already owned)` : reward.label,
        fireworksDelta,
        moneyDelta,
        coinId: coinAwarded,
        alreadyOwned,
        serverTimeMs
      })
    ];
    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, reason: "Balance changed during spin. Please try again \u2014 no money was deducted." });
        return;
      }
      console.error("[event-wheel-commit-error]", commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: "Spin could not be completed. No money was deducted." });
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
      serverTimeMs
    });
  });
  app.post("/api/event/shop/buy", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Please sign in to buy event coins." });
      return;
    }
    const body = req.body;
    const coinId = typeof body?.coinId === "string" ? body.coinId.trim() : "";
    const purchaseId = typeof body?.purchaseId === "string" ? body.purchaseId.trim() : "";
    const coin = EVENT_SHOP_COIN_MAP.get(coinId);
    if (!coin || !coin.fireworksPrice || coin.fireworksPrice <= 0) {
      res.status(400).json({ ok: false, reason: "This coin is not available in the Fireworks Shop." });
      return;
    }
    if (!SAFE_TX_ID_REGEX.test(purchaseId)) {
      res.status(400).json({ ok: false, reason: "Invalid purchase request ID." });
      return;
    }
    const serverTimeMs = Date.now();
    const config = await fetchActiveEventConfig();
    if (!isNewYearEventLive(config, serverTimeMs)) {
      res.status(403).json({
        ok: false,
        eventEnded: true,
        reason: "The New Year's Fireworks Festival has ended. Event shop purchases are closed.",
        serverTimeMs
      });
      return;
    }
    const existingTx = await fsGetDoc(`eventTransactions/${purchaseId}`, bearerToken);
    if (existingTx.exists) {
      res.status(409).json({ ok: false, reason: "This purchase was already processed." });
      return;
    }
    const [playerRes, eventRes] = await Promise.all([
      fsGetDoc(`players/${tokenUser.uid}`, bearerToken),
      fsGetDoc(`newYearEvent/${tokenUser.uid}`, bearerToken)
    ]);
    if (!playerRes.exists || !playerRes.data || !playerRes.updateTime) {
      res.status(404).json({ ok: false, reason: "Player save not found." });
      return;
    }
    const playerData = playerRes.data;
    const username = typeof playerData.username === "string" && playerData.username.length >= 3 ? playerData.username : `Player_${tokenUser.uid.slice(0, 6)}`;
    const currentProgress = parseEventProgressDoc(tokenUser.uid, username, eventRes.data);
    const currentOwnedCoins = Array.isArray(playerData.ownedCoinIds) ? Array.from(new Set(playerData.ownedCoinIds.map(String))) : ["bronze_starter"];
    if (currentOwnedCoins.includes(coinId) || currentProgress.ownedEventCoinIds.includes(coinId)) {
      res.status(409).json({ ok: false, reason: `You already own ${coin.name}.` });
      return;
    }
    if (currentProgress.fireworksBalance < coin.fireworksPrice) {
      res.status(400).json({
        ok: false,
        reason: `You need ${coin.fireworksPrice.toLocaleString()} Fireworks to buy ${coin.name}.`,
        fireworksBalance: currentProgress.fireworksBalance
      });
      return;
    }
    const nextOwnedCoins = currentOwnedCoins.length < 30 ? [...currentOwnedCoins, coinId] : currentOwnedCoins;
    const nextOwnedEventCoins = Array.from(/* @__PURE__ */ new Set([...currentProgress.ownedEventCoinIds, coinId]));
    const updatedProgress = {
      ...currentProgress,
      username,
      fireworksBalance: currentProgress.fireworksBalance - coin.fireworksPrice,
      totalFireworksSpent: currentProgress.totalFireworksSpent + coin.fireworksPrice,
      ownedEventCoinIds: nextOwnedEventCoins,
      updatedAtMs: serverTimeMs
    };
    const writes = [
      {
        update: {
          name: getFirestoreDocName(`players/${tokenUser.uid}`),
          fields: toFsFields({
            ownedCoinIds: nextOwnedCoins
          })
        },
        updateMask: { fieldPaths: ["ownedCoinIds"] },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { updateTime: playerRes.updateTime }
      },
      {
        update: {
          name: getFirestoreDocName(`newYearEvent/${tokenUser.uid}`),
          fields: buildEventProgressFsFields(updatedProgress)
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: eventRes.exists && eventRes.updateTime ? { updateTime: eventRes.updateTime } : { exists: false }
      },
      buildEventTxFsWrite({
        id: purchaseId,
        userId: tokenUser.uid,
        username,
        txType: "shop_purchase",
        rewardId: coinId,
        label: `Purchased ${coin.name} (${coin.fireworksPrice.toLocaleString()} FW)`,
        fireworksDelta: -coin.fireworksPrice,
        moneyDelta: 0,
        coinId,
        serverTimeMs
      })
    ];
    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      if (commitRes.status === 409) {
        res.status(409).json({ ok: false, reason: "Account updated concurrently. Please retry." });
        return;
      }
      console.error("[event-shop-commit-error]", commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: "Purchase failed. No Fireworks were spent." });
      return;
    }
    res.json({
      ok: true,
      coinId,
      fireworksBalance: updatedProgress.fireworksBalance,
      ownedCoinIds: nextOwnedCoins,
      eventProgress: updatedProgress,
      serverTimeMs
    });
  });
  app.post("/api/event/config", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Authentication required." });
      return;
    }
    if (!await isAuthorizedOwner(tokenUser)) {
      res.status(403).json({ ok: false, reason: "Only the verified owner may update event settings." });
      return;
    }
    const body = req.body;
    if (typeof body?.enabled !== "boolean") {
      res.status(400).json({ ok: false, reason: "Enabled flag must be boolean." });
      return;
    }
    const title = typeof body?.title === "string" && body.title.trim().length > 0 ? body.title.trim().slice(0, 80) : DEFAULT_NEW_YEAR_EVENT_CONFIG.title;
    const deadlineIso = typeof body?.deadlineIso === "string" ? body.deadlineIso.trim() : "";
    const deadlineMs = Date.parse(deadlineIso);
    if (!deadlineIso || !Number.isFinite(deadlineMs)) {
      res.status(400).json({ ok: false, reason: "Valid ISO deadline date/time is required." });
      return;
    }
    const timezone = typeof body?.timezone === "string" && body.timezone.trim().length > 0 ? body.timezone.trim().slice(0, 60) : DEFAULT_NEW_YEAR_EVENT_CONFIG.timezone;
    const policy = body?.currencyExpirationPolicy;
    if (policy !== "preserve" && policy !== "freeze" && policy !== "convert_disabled") {
      res.status(400).json({ ok: false, reason: "Invalid currency expiration policy." });
      return;
    }
    const logId = `evtcfg_${crypto2.randomBytes(6).toString("hex")}`;
    const writes = [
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
            updatedByUsername: "junior_owner"
          })
        },
        updateTransforms: [{ fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }]
      },
      {
        update: {
          name: getFirestoreDocName(`adminLogs/${logId}`),
          fields: toFsFields({
            action: "update_new_year_event",
            category: "config",
            adminUid: tokenUser.uid,
            adminUsername: "junior_owner",
            targetUserId: NEW_YEAR_EVENT_ID,
            targetUsername: "Global Festival",
            summary: `${body.enabled ? "Enabled" : "Disabled"} New Year event (deadline: ${deadlineIso}, policy: ${policy})`
          })
        },
        updateTransforms: [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }],
        currentDocument: { exists: false }
      }
    ];
    const commitRes = await fsCommitWrites(writes, bearerToken);
    if (!commitRes.ok) {
      console.error("[event-config-commit-error]", commitRes.status, commitRes.errorText?.slice(0, 240));
      res.status(500).json({ ok: false, reason: "Could not save event configuration." });
      return;
    }
    eventConfigCache = null;
    const updatedConfig = await fetchActiveEventConfig(true);
    res.json({
      ok: true,
      config: updatedConfig,
      isLive: isNewYearEventLive(updatedConfig, Date.now()),
      serverTimeMs: Date.now()
    });
  });
  app.get("/api/event/admin/stats", async (req, res) => {
    const tokenUser = await verifyFirebaseBearerToken(req);
    const bearerToken = getBearerToken(req);
    if (!tokenUser || !bearerToken) {
      res.status(401).json({ ok: false, reason: "Authentication required." });
      return;
    }
    if (!await isAuthorizedOwner(tokenUser)) {
      res.status(403).json({ ok: false, reason: "Only the verified owner may view festival analytics." });
      return;
    }
    const [playersRes, txRes] = await Promise.all([
      fsListCollection("newYearEvent", bearerToken, 500),
      fsListCollection("eventTransactions", bearerToken, 500)
    ]);
    const playerDocs = playersRes.ok ? playersRes.docs : [];
    const txDocs = txRes.ok ? txRes.docs : [];
    let totalFireworksEarned = 0;
    let totalFireworksSpent = 0;
    let totalWheelSpins = 0;
    let participatingPlayers = 0;
    const rewardCounts = {};
    for (const row of playerDocs) {
      const uname = String(row.data.username || "");
      if (uname.toLowerCase().startsWith("e2e_")) continue;
      participatingPlayers += 1;
      totalFireworksEarned += Math.max(0, Math.floor(Number(row.data.totalFireworksEarned || 0)));
      totalFireworksSpent += Math.max(0, Math.floor(Number(row.data.totalFireworksSpent || 0)));
      totalWheelSpins += Math.max(0, Math.floor(Number(row.data.wheelSpinsCount || 0)));
      const counts = row.data.wheelRewardCounts;
      if (counts && typeof counts === "object" && !Array.isArray(counts)) {
        for (const [k, v] of Object.entries(counts)) {
          rewardCounts[k] = (rewardCounts[k] || 0) + Math.max(0, Math.floor(Number(v) || 0));
        }
      }
    }
    const allTx = txDocs.map((row) => ({
      id: String(row.data.id || row.id),
      userId: String(row.data.userId || ""),
      username: String(row.data.username || ""),
      txType: String(row.data.txType || "click_reward"),
      rewardId: String(row.data.rewardId || ""),
      label: String(row.data.label || ""),
      fireworksDelta: Number(row.data.fireworksDelta || 0),
      moneyDelta: Number(row.data.moneyDelta || 0),
      coinId: String(row.data.coinId || ""),
      alreadyOwned: row.data.alreadyOwned === true,
      serverTimeMs: Number(row.data.serverTimeMs || 0)
    })).filter((t) => !t.username.toLowerCase().startsWith("e2e_")).sort((a, b) => b.serverTimeMs - a.serverTimeMs);
    const totalShopPurchases = allTx.filter((t) => t.txType === "shop_purchase").length;
    const suspiciousRecords = allTx.filter((t) => t.txType === "suspicious_flag").slice(0, 80);
    const transactions = allTx.filter((t) => t.txType !== "suspicious_flag" || t.rewardId !== "click_batch").slice(0, 100);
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
      serverTimeMs: Date.now()
    });
  });
  const isCompiledProdBundle = path.basename(__filename) === "server.js";
  const isProd = process.env.NODE_ENV === "production" || Boolean(process.env.K_SERVICE) || isCompiledProdBundle;
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    const indexFile = path.resolve(distDir, "index.html");
    if (!fs.existsSync(indexFile)) {
      console.warn(`Warning: production build not found at ${indexFile}. Run "npm run build".`);
    }
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }
  const rawPort = process.env.PORT?.trim();
  const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : Number.NaN;
  const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3e3;
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(
      `Click the Coin server (${isProd ? "production" : "development"}) listening on http://0.0.0.0:${port}`
    );
  });
  server.on("error", (err) => {
    console.error("Failed to bind server port:", err);
    process.exit(1);
  });
  const shutdown = (signal) => {
    console.log(`Received ${signal}, closing HTTP server\u2026`);
    server.close(() => process.exit(0));
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
if (process.env.CLICK_THE_COIN_NO_AUTO_START !== "1") {
  startServer().catch((err) => {
    console.error("Fatal server startup error:", err);
    process.exit(1);
  });
}
export {
  computeEmailSha256,
  getPart2ServerState,
  isAuthorizedOwner
};
