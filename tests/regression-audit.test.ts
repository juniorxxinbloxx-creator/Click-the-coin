import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.CLICK_THE_COIN_NO_AUTO_START = '1';

async function run() {
  const {
    BASE_CLICK_VALUE,
    EVENT_COIN_IDS,
    EVENT_SHOP_COINS,
    PREMIUM_COIN_IDS,
    UPGRADES,
    computeMaxPlausibleEarningsDelta,
    createInitialSave,
    getCoinById,
    getEffectiveClickValue,
    getEffectiveMps,
    getNextRebirthThreshold,
    getRebirthMultiplier,
    getUpgradeCost,
  } = await import('../src/game/economy.ts');
  const {
    CLICKS_PER_FIREWORKS_REWARD,
    FIREWORKS_PER_CLICK_CYCLE,
    NEW_YEAR_WHEEL_REWARDS,
    TEMP_BOOST_DURATION_MS,
    TEMP_BOOST_MAX_STACKED_MS,
    WHEEL_TOTAL_WEIGHT,
    computeNextTempBoostState,
    createInitialEventProgress,
    getActiveTempBoostMultiplier,
    getClickCycleProgress,
    getWheelRewardProbabilitySum,
    selectWheelRewardFromRoll,
  } = await import('../src/game/newYearEvent.ts');
  const { formatMoney, formatRate } = await import('../src/game/format.ts');
  const { rankLeaderboardEntries, sanitizeSavePayload } = await import('../src/lib/cloudSync.ts');
  type LeaderboardEntry = import('../src/game/types.ts').LeaderboardEntry;
  type PlayerSaveData = import('../src/game/types.ts').PlayerSaveData;

  /**
   * Mirrors the exact UID cache-recovery merge logic in src/App.tsx
   * so we regression-test that premium AND event coins are never wiped to bronze_starter.
   */
  function mergeUidCacheRecovery(cloud: PlayerSaveData, rawCached: PlayerSaveData): PlayerSaveData {
    const rawCachedEquippedCoinId =
      typeof rawCached.equippedCoinId === 'string' && rawCached.equippedCoinId.length > 0
        ? rawCached.equippedCoinId
        : null;
    const sanitizedCache = sanitizeSavePayload(rawCached, cloud.ownerId, false);
    const preservedProtectedCoins = cloud.ownedCoinIds.filter(
      (id) => PREMIUM_COIN_IDS.has(id) || EVENT_COIN_IDS.has(id)
    );
    const mergedOwnedCoins = Array.from(
      new Set([...sanitizedCache.ownedCoinIds, ...preservedProtectedCoins])
    ).slice(0, 30);
    const resolvedEquippedCoin =
      rawCachedEquippedCoinId && mergedOwnedCoins.includes(rawCachedEquippedCoinId)
        ? rawCachedEquippedCoinId
        : mergedOwnedCoins.includes(cloud.equippedCoinId)
          ? cloud.equippedCoinId
          : mergedOwnedCoins[0];
    return {
      ...sanitizedCache,
      ownerId: cloud.ownerId,
      username: cloud.username,
      isVerifiedOwner: cloud.isVerifiedOwner,
      hasDoubleMoney: cloud.hasDoubleMoney === true,
      premiumPurchases: cloud.premiumPurchases || [],
      ownedCoinIds: mergedOwnedCoins,
      equippedCoinId: resolvedEquippedCoin,
      maxLifetimeEarnings: Math.max(
        Number(sanitizedCache.maxLifetimeEarnings || 0),
        Number(cloud.maxLifetimeEarnings || 0),
        sanitizedCache.lifetimeEarnings,
        sanitizedCache.balance
      ),
    };
  }

  // ---------------------------------------------------------------------------
  // SCENARIO A: New Player Lifecycle
  // ---------------------------------------------------------------------------
  const newPlayer = createInitialSave('uid_new_player', 'FreshMint');
  assert.equal(newPlayer.balance, 0);
  assert.equal(newPlayer.lifetimeEarnings, 0);
  assert.equal(newPlayer.maxLifetimeEarnings, 0);
  assert.equal(newPlayer.rebirthCount, 0);
  assert.deepEqual(newPlayer.ownedCoinIds, ['bronze_starter']);
  assert.equal(newPlayer.equippedCoinId, 'bronze_starter');
  assert.equal(getEffectiveClickValue(newPlayer, 1, 1), BASE_CLICK_VALUE);
  assert.equal(getEffectiveMps(newPlayer, 1, 1), 0);

  const polishUpgrade = UPGRADES.find((u) => u.id === 'click_polish');
  const piggyUpgrade = UPGRADES.find((u) => u.id === 'mps_piggy');
  assert.ok(polishUpgrade && piggyUpgrade);

  const firstPolishCost = getUpgradeCost(polishUpgrade, 0);
  assert.ok(firstPolishCost > 0);
  const afterClicks: PlayerSaveData = {
    ...newPlayer,
    balance: 100 * BASE_CLICK_VALUE,
    lifetimeEarnings: 100 * BASE_CLICK_VALUE,
    maxLifetimeEarnings: 100 * BASE_CLICK_VALUE,
    runEarnings: 100 * BASE_CLICK_VALUE,
    totalClicks: 100,
  };
  const afterUpgrade: PlayerSaveData = {
    ...afterClicks,
    balance: afterClicks.balance - firstPolishCost,
    clickUpgradeLevels: { [polishUpgrade.id]: 1 },
    mpsUpgradeLevels: { [piggyUpgrade.id]: 1 },
  };
  assert.ok(getEffectiveClickValue(afterUpgrade, 1, 1) > getEffectiveClickValue(newPlayer, 1, 1));
  assert.ok(getEffectiveMps(afterUpgrade, 1, 1) > 0);
  const plausibleDelta = computeMaxPlausibleEarningsDelta(afterClicks, afterUpgrade, 10);
  assert.ok(plausibleDelta > 25, 'Server plausible delta must allow normal early progression');

  const sanitizedNew = sanitizeSavePayload(afterUpgrade, 'uid_new_player', false);
  assert.equal(sanitizedNew.maxLifetimeEarnings, afterUpgrade.lifetimeEarnings);
  assert.equal(sanitizedNew.equippedCoinId, 'bronze_starter');

  // ---------------------------------------------------------------------------
  // SCENARIO B: Experienced Player & Cache-Recovery Coin Wipe Prevention
  // ---------------------------------------------------------------------------
  const ownerCoin = getCoinById('owner_coin');
  const fireworkCoin = getCoinById('firework_coin');
  assert.equal(ownerCoin.multiplier, 10000);
  assert.equal(fireworkCoin.multiplier, 750);

  // B1. junior_owner with owner_coin (10,000x) + 4x boost
  const juniorCloud: PlayerSaveData = {
    ...createInitialSave('uid_junior', 'junior_owner'),
    balance: 10_000_000_000,
    lifetimeEarnings: 41_287_867_161_359.555,
    maxLifetimeEarnings: 41_287_867_161_359.555,
    runEarnings: 41_287_867_161_359.555,
    ownedCoinIds: ['bronze_starter', 'admin_coin', 'owner_coin'],
    equippedCoinId: 'owner_coin',
    mpsUpgradeLevels: { mps_vault: 500 },
    isVerifiedOwner: true,
    hasDoubleMoney: false,
    premiumPurchases: ['owner_coin', 'admin_coin'],
  };
  const juniorRecovered = mergeUidCacheRecovery(juniorCloud, {
    ...juniorCloud,
    balance: juniorCloud.balance + 500, // Slightly ahead locally -> triggers cache recovery!
  });
  assert.equal(juniorRecovered.equippedCoinId, 'owner_coin', 'owner_coin must NEVER be wiped to bronze_starter');
  assert.ok(juniorRecovered.ownedCoinIds.includes('owner_coin'));
  assert.ok(juniorRecovered.ownedCoinIds.includes('admin_coin'));
  const juniorBronzeMps = getEffectiveMps({ ...juniorCloud, equippedCoinId: 'bronze_starter' }, 1, 1);
  const juniorOwner4xMps = getEffectiveMps(juniorRecovered, 1, 4);
  assert.equal(juniorOwner4xMps, Math.round(juniorBronzeMps * 10000 * 4 * 10000) / 10000);
  assert.equal(juniorOwner4xMps / juniorBronzeMps, 40_000);

  // B2. llxincoin with firework_coin (750x) + Rebirth 6 (4.0x) + 2x boost
  const llxinCloud: PlayerSaveData = {
    ...createInitialSave('uid_llxin', 'llxincoin'),
    balance: 731_700_000_000,
    lifetimeEarnings: 6_578_111_308_292.927,
    maxLifetimeEarnings: 6_578_111_308_292.927,
    runEarnings: 731_700_000_000,
    totalClicks: 6411,
    rebirthCount: 6,
    ownedCoinIds: ['bronze_starter', 'gold_sovereign', 'diamond_star', 'emerald_relic', 'firework_coin'],
    equippedCoinId: 'firework_coin',
    mpsUpgradeLevels: { mps_reserve: 38 },
  };
  const llxinRecovered = mergeUidCacheRecovery(llxinCloud, {
    ...llxinCloud,
    balance: llxinCloud.balance + 1_000_000,
  });
  assert.equal(llxinRecovered.equippedCoinId, 'firework_coin', 'firework_coin must NEVER be wiped to bronze_starter');
  assert.ok(llxinRecovered.ownedCoinIds.includes('firework_coin'));
  assert.equal(
    getEffectiveClickValue(llxinRecovered, 1, 2),
    Math.round(getEffectiveClickValue({ ...llxinCloud, equippedCoinId: 'bronze_starter' }, 1, 1) * 750 * 2 * 10000) / 10000
  );
  assert.equal(
    getEffectiveMps(llxinRecovered, 1, 2),
    Math.round(getEffectiveMps({ ...llxinCloud, equippedCoinId: 'bronze_starter' }, 1, 1) * 750 * 2 * 10000) / 10000
  );

  // B3. Tamper protection: unowned premium/event coin in localStorage is NOT granted
  const tamperedCache: PlayerSaveData = {
    ...llxinCloud,
    ownedCoinIds: [...llxinCloud.ownedCoinIds, 'owner_coin', 'galaxy_blast_coin'],
    equippedCoinId: 'owner_coin',
    balance: llxinCloud.balance + 100,
  };
  const tamperedRecovered = mergeUidCacheRecovery(llxinCloud, tamperedCache);
  assert.equal(tamperedRecovered.ownedCoinIds.includes('owner_coin'), false);
  assert.equal(tamperedRecovered.ownedCoinIds.includes('galaxy_blast_coin'), false);
  assert.equal(tamperedRecovered.equippedCoinId, 'firework_coin');

  // ---------------------------------------------------------------------------
  // SCENARIO C: Rebirth Scaling & Record Preservation
  // ---------------------------------------------------------------------------
  assert.equal(getRebirthMultiplier(0), 1);
  assert.equal(getRebirthMultiplier(1), 2);
  assert.equal(getRebirthMultiplier(6), 7);
  assert.equal(getRebirthMultiplier(10), 11);
  assert.equal(getRebirthMultiplier(11), 12);
  assert.equal(getRebirthMultiplier(15), 16);
  assert.equal(getRebirthMultiplier(16), 16);
  const t0 = getNextRebirthThreshold(0);
  const t1 = getNextRebirthThreshold(1);
  const t6 = getNextRebirthThreshold(6);
  assert.equal(t0, 10_000);
  assert.equal(t1, 100_000);
  assert.equal(t6, 10_000_000_000);

  const postRebirth: PlayerSaveData = {
    ...llxinRecovered,
    balance: 0,
    runEarnings: 0,
    clickUpgradeLevels: {},
    mpsUpgradeLevels: {},
    rebirthCount: llxinRecovered.rebirthCount + 1,
  };
  const sanitizedRebirth = sanitizeSavePayload(postRebirth, 'uid_llxin', true);
  assert.equal(sanitizedRebirth.rebirthCount, 7);
  assert.equal(sanitizedRebirth.maxLifetimeEarnings, llxinRecovered.maxLifetimeEarnings);
  assert.ok(sanitizedRebirth.ownedCoinIds.includes('firework_coin'));
  assert.equal(getRebirthMultiplier(sanitizedRebirth.rebirthCount), 8);

  // ---------------------------------------------------------------------------
  // SCENARIO D: Leaderboard Ranking (Problem B & Problem C)
  // ---------------------------------------------------------------------------
  const nowMs = 1_800_000_000_000;
  const fixtureEntries: LeaderboardEntry[] = [
    {
      userId: 'uid_junior',
      username: 'junior_owner',
      lifetimeEarnings: 41_287_867_161_359.555,
      maxLifetimeEarnings: 41_287_867_161_359.555,
      moneyPerSecond: 81_802_680_000,
      rebirthCount: 0,
      equippedCoinId: 'owner_coin',
      coinsOwned: 3,
      isVerifiedOwner: true,
      updatedAtMs: nowMs,
    },
    {
      userId: 'uid_llxin',
      username: 'llxincoin',
      lifetimeEarnings: 6_578_111_308_292.927,
      maxLifetimeEarnings: 6_578_111_308_292.927,
      moneyPerSecond: 7_330_000_000,
      rebirthCount: 6,
      equippedCoinId: 'firework_coin',
      coinsOwned: 5,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
    // Older duplicate for llxincoin should be dropped in favor of newer updatedAtMs
    {
      userId: 'uid_llxin',
      username: 'llxincoin',
      lifetimeEarnings: 100,
      maxLifetimeEarnings: 100,
      moneyPerSecond: 5_499_852,
      rebirthCount: 1,
      equippedCoinId: 'bronze_starter',
      coinsOwned: 1,
      isVerifiedOwner: false,
      updatedAtMs: nowMs - 60_000,
    },
    // String-sort trap players: $900 vs $10,000,000,000,000 vs $5.5M vs $2.1Qa
    {
      userId: 'uid_nine',
      username: 'NineHundred',
      lifetimeEarnings: 900,
      maxLifetimeEarnings: 900,
      moneyPerSecond: 900,
      rebirthCount: 10,
      equippedCoinId: 'bronze_starter',
      coinsOwned: 1,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
    {
      userId: 'uid_mid',
      username: 'MidBillion',
      lifetimeEarnings: 10_000_000_000,
      maxLifetimeEarnings: 10_000_000_000,
      moneyPerSecond: 5_500_000,
      rebirthCount: 2,
      equippedCoinId: 'gold_sovereign',
      coinsOwned: 4,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
    {
      userId: 'uid_nan',
      username: 'ZeroGuard',
      lifetimeEarnings: Number.NaN,
      maxLifetimeEarnings: -50,
      moneyPerSecond: Number.POSITIVE_INFINITY,
      rebirthCount: -3,
      equippedCoinId: 'bronze_starter',
      coinsOwned: 1,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
    // Filtered non-genuine records
    {
      userId: 'e2e_test_1',
      username: 'e2e_fake',
      lifetimeEarnings: 999_999_999_999_999,
      maxLifetimeEarnings: 999_999_999_999_999,
      moneyPerSecond: 999_999_999_999,
      rebirthCount: 99,
      equippedCoinId: 'owner_coin',
      coinsOwned: 10,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
    {
      userId: 'guest',
      username: 'GuestPlayer',
      lifetimeEarnings: 999_999_999_999_999,
      maxLifetimeEarnings: 999_999_999_999_999,
      moneyPerSecond: 999_999_999_999,
      rebirthCount: 99,
      equippedCoinId: 'owner_coin',
      coinsOwned: 10,
      isVerifiedOwner: false,
      updatedAtMs: nowMs,
    },
  ];

  // Most Money: junior_owner ($41.29T) MUST be #1, llxincoin ($6.58T) MUST be #2
  const moneyRank = rankLeaderboardEntries(fixtureEntries, 'maxLifetimeEarnings', 'uid_junior');
  assert.equal(moneyRank.totalPlayers, 5, 'e2e/guest/duplicate entries must be excluded');
  assert.equal(moneyRank.topEntries[0].username, 'junior_owner');
  assert.equal(moneyRank.topEntries[1].username, 'llxincoin');
  assert.equal(moneyRank.topEntries[2].username, 'MidBillion');
  assert.equal(moneyRank.playerRank, 1);
  assert.deepEqual(moneyRank.playerEntry, moneyRank.topEntries[0]);

  const moneyRankLlxin = rankLeaderboardEntries(fixtureEntries, 'maxLifetimeEarnings', 'uid_llxin');
  assert.equal(moneyRankLlxin.playerRank, 2);
  assert.equal(moneyRankLlxin.playerEntry?.maxLifetimeEarnings, 6_578_111_308_292.927);
  assert.deepEqual(moneyRankLlxin.playerEntry, moneyRankLlxin.topEntries[1]);

  // Money Per Second: strictly numeric descending ($81.8B -> $7.33B -> $5.50M -> $900 -> $0)
  const mpsRank = rankLeaderboardEntries(fixtureEntries, 'moneyPerSecond', 'uid_llxin');
  assert.equal(mpsRank.topEntries[0].username, 'junior_owner');
  assert.equal(mpsRank.topEntries[1].username, 'llxincoin');
  assert.equal(mpsRank.topEntries[2].username, 'MidBillion');
  assert.equal(mpsRank.topEntries[3].username, 'NineHundred');
  assert.equal(mpsRank.topEntries[4].username, 'ZeroGuard');
  assert.equal(mpsRank.playerRank, 2);
  assert.deepEqual(mpsRank.playerEntry, mpsRank.topEntries[1]);

  // Most Rebirths: NineHundred (10) #1 -> llxincoin (6) #2 -> MidBillion (2) #3 -> junior_owner (0) #4
  const rebirthRank = rankLeaderboardEntries(fixtureEntries, 'rebirthCount', 'uid_junior');
  assert.equal(rebirthRank.topEntries[0].username, 'NineHundred');
  assert.equal(rebirthRank.topEntries[1].username, 'llxincoin');
  assert.equal(rebirthRank.topEntries[2].username, 'MidBillion');
  assert.equal(rebirthRank.topEntries[3].username, 'junior_owner');
  assert.equal(rebirthRank.playerRank, 4);
  assert.deepEqual(rebirthRank.playerEntry, rebirthRank.topEntries[3]);

  // Formatter consistency checks
  assert.equal(formatMoney(41_287_867_161_359.555), '$41.29T');
  assert.equal(formatMoney(6_578_111_308_292.927), '$6.58T');
  assert.equal(formatMoney(81_802_680_000) + '/s', '$81.80B/s');
  assert.equal(formatRate(7_330_000_000), '$7.33B/sec');

  // ---------------------------------------------------------------------------
  // SCENARIO E: New Year's Fireworks Festival Systems
  // ---------------------------------------------------------------------------
  const cycle0 = getClickCycleProgress(249);
  assert.equal(cycle0.completedCycles, 0);
  const cycle1 = getClickCycleProgress(CLICKS_PER_FIREWORKS_REWARD);
  assert.equal(cycle1.completedCycles, 1);
  assert.equal(cycle1.totalFireworksFromClicks, FIREWORKS_PER_CLICK_CYCLE);

  // Exact wheel probabilities sum to 1000 (100.0%)
  assert.equal(NEW_YEAR_WHEEL_REWARDS.length, 7);
  assert.equal(getWheelRewardProbabilitySum(), WHEEL_TOTAL_WEIGHT);
  assert.equal(WHEEL_TOTAL_WEIGHT, 1000);
  const expectedPercents = [43, 1, 8.5, 4, 34, 9, 0.5];
  assert.deepEqual(
    NEW_YEAR_WHEEL_REWARDS.map((r) => r.probabilityPercent),
    expectedPercents
  );
  // Boundary rolls cover first and last slice cleanly
  assert.equal(selectWheelRewardFromRoll(0).id, 'money_5m');
  assert.equal(selectWheelRewardFromRoll(999).id, 'coin_galaxy_blast');

  // Shop coins all have valid positive fireworksPrice
  assert.ok(EVENT_SHOP_COINS.length >= 6);
  for (const c of EVENT_SHOP_COINS) {
    assert.ok(typeof c.fireworksPrice === 'number' && c.fireworksPrice > 0);
  }

  // Non-stacking boosts (never 8x or 16x; 4x never downgraded to 2x)
  const evBase = createInitialEventProgress('uid_ev', 'EventTester');
  const b2 = computeNextTempBoostState(evBase, 2, TEMP_BOOST_DURATION_MS, nowMs);
  assert.equal(b2.activeBoostMultiplier, 2);
  const b2Ext = computeNextTempBoostState(b2, 2, TEMP_BOOST_DURATION_MS, nowMs + 1000);
  assert.equal(b2Ext.activeBoostMultiplier, 2);
  assert.equal(b2Ext.activeBoostExpiresAtMs, b2.activeBoostExpiresAtMs + TEMP_BOOST_DURATION_MS);
  const b2Cap = computeNextTempBoostState(
    { activeBoostMultiplier: 2, activeBoostStartedAtMs: nowMs, activeBoostExpiresAtMs: nowMs + TEMP_BOOST_MAX_STACKED_MS },
    2,
    TEMP_BOOST_DURATION_MS,
    nowMs
  );
  assert.equal(b2Cap.activeBoostExpiresAtMs, nowMs + TEMP_BOOST_MAX_STACKED_MS);
  const b4 = computeNextTempBoostState(b2, 4, TEMP_BOOST_DURATION_MS, nowMs + 2000);
  assert.equal(b4.activeBoostMultiplier, 4);
  const b4Keep = computeNextTempBoostState(b4, 2, TEMP_BOOST_DURATION_MS, nowMs + 3000);
  assert.equal(b4Keep.activeBoostMultiplier, 4);
  assert.equal(getActiveTempBoostMultiplier(b4Keep, nowMs + TEMP_BOOST_DURATION_MS + 5000), 1);

  // ---------------------------------------------------------------------------
  // Live Read-Only Production Safety Check (NO writes to real player docs)
  // ---------------------------------------------------------------------------
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId: string;
    firestoreDatabaseId: string;
  };
  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

  const lbRes = await fetch(`${firestoreBase}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'leaderboard' }], limit: 50 } }),
  });
  assert.equal(lbRes.status, 200, 'Public leaderboard read must return 200');
  const lbRows = (await lbRes.json()) as Array<{
    document?: {
      name?: string;
      fields?: Record<
        string,
        { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }
      >;
    };
  }>;
  const parsedLive: LeaderboardEntry[] = lbRows
    .filter((r) => Boolean(r.document?.fields))
    .map((r) => {
      const f = r.document!.fields!;
      const docId = (r.document!.name || '').split('/').pop() || '';
      const readNum = (field?: { integerValue?: string; doubleValue?: number }) =>
        field?.doubleValue ?? (field?.integerValue ? Number(field.integerValue) : 0);
      return {
        userId: f.userId?.stringValue || docId,
        username: f.username?.stringValue || '',
        lifetimeEarnings: readNum(f.lifetimeEarnings),
        maxLifetimeEarnings: readNum(f.maxLifetimeEarnings),
        moneyPerSecond: readNum(f.moneyPerSecond),
        rebirthCount: Math.floor(readNum(f.rebirthCount)),
        equippedCoinId: f.equippedCoinId?.stringValue || 'bronze_starter',
        coinsOwned: Math.max(1, Math.floor(readNum(f.coinsOwned))),
        isVerifiedOwner: f.isVerifiedOwner?.booleanValue === true,
        updatedAtMs: nowMs,
      };
    });

  const liveMoneyRanked = rankLeaderboardEntries(parsedLive, 'maxLifetimeEarnings');
  assert.ok(
    liveMoneyRanked.topEntries.some((e) => e.username === 'junior_owner'),
    'junior_owner must be present on live leaderboard'
  );
  assert.ok(
    liveMoneyRanked.topEntries.some((e) => e.username === 'llxincoin'),
    'llxincoin must be present on live leaderboard'
  );
  for (let i = 1; i < liveMoneyRanked.topEntries.length; i += 1) {
    assert.ok(
      liveMoneyRanked.topEntries[i - 1].maxLifetimeEarnings >=
        liveMoneyRanked.topEntries[i].maxLifetimeEarnings,
      'Live Most Money rankings must be strictly descending'
    );
  }

  // Unauthenticated Firestore write must be rejected (403)
  const unauthWrite = await fetch(`${firestoreBase}/leaderboard/security_probe_should_fail`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { username: { stringValue: 'attacker' } } }),
  });
  assert.equal(unauthWrite.status, 403, 'Unauthenticated Firestore leaderboard write must be denied (403)');

  // Unauthenticated server API routes must reject (401)
  const unauthSpin = await fetch('http://127.0.0.1:3000/api/event/wheel/spin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txId: 'probe_1' }),
  });
  assert.equal(unauthSpin.status, 401, 'Unauthenticated /api/event/wheel/spin must return 401');

  const unauthShop = await fetch('http://127.0.0.1:3000/api/event/shop/buy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coinId: 'sparkler_coin', txId: 'probe_2' }),
  });
  assert.equal(unauthShop.status, 401, 'Unauthenticated /api/event/shop/buy must return 401');

  const unauthAdmin = await fetch('http://127.0.0.1:3000/api/admin/verify');
  assert.equal(unauthAdmin.status, 401, 'Unauthenticated /api/admin/verify must return 401');

  const unauthValidate = await fetch('http://127.0.0.1:3000/api/validate-progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerId: 'attacker' }),
  });
  assert.equal(unauthValidate.status, 401, 'Unauthenticated /api/validate-progress must return 401');

  console.log('Regression audit passed: Scenarios A-E + live read-only Firestore & API auth probes.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Regression audit test FAILED:', err);
  process.exit(1);
});
