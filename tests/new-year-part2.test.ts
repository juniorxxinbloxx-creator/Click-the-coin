import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deleteUser, signOut, type User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';

process.env.CLICK_THE_COIN_NO_AUTO_START = '1';

// Route relative /api/* requests in Node to the live Express server on port 3000
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === 'string' && input.startsWith('/')) {
    return nativeFetch(`http://127.0.0.1:3000${input}`, init);
  }
  return nativeFetch(input, init);
};

async function run() {
  const {
    NEW_YEAR_WHEEL_REWARDS,
    NEW_YEAR_PART2_WHEEL_REWARDS,
    ALL_WHEEL_REWARDS,
    PART2_RELEASE_ISO,
    PART2_RELEASE_MS,
    PART2_TIMEZONE,
    TEMP_BOOST_DURATION_MS,
    TEMP_BOOST_MAX_STACKED_MS,
    WHEEL_TOTAL_WEIGHT,
    computeNextTempBoostState,
    createInitialEventProgress,
    formatCountdownParts,
    getActiveTempBoostMultiplier,
    getActiveWheelRewards,
    getPart2CountdownMs,
    getWheelRewardProbabilitySum,
    isNewYearPart2Released,
    selectWheelRewardFromRoll,
  } = await import('../src/game/newYearEvent.ts');

  const {
    COINS,
    MAX_REBIRTH_LEVEL,
    PART1_MAX_REBIRTH_LEVEL,
    REBIRTH_TIERS,
    createInitialSave,
    getCoinById,
    getEffectiveClickValue,
    getEffectiveMps,
    getMaxRebirthLevelForTime,
    getNextRebirthThreshold,
    getNextRebirthTier,
    getRebirthMultiplier,
    getRebirthTiersForRelease,
    isMaxRebirthLevel,
  } = await import('../src/game/economy.ts');

  const { getPart2ServerState } = await import('../server.ts');
  const { auth, createUserWithEmailAndPassword, db } = await import('../src/lib/firebase.ts');
  const { createRegisteredAccount, sha256EmailHex } = await import('../src/lib/authService.ts');
  const { performRebirthOnServer } = await import('../src/lib/cloudSync.ts');
  const { spinNewYearWheel } = await import('../src/lib/eventService.ts');

  // ---------------------------------------------------------------------------
  // 1 & 2. Exact Botswana Timezone Release Timestamp & Live Countdown Accuracy
  // ---------------------------------------------------------------------------
  // December 31, 2026 at 00:00:00 Africa/Gaborone (UTC+2) === 2026-12-30T22:00:00.000Z
  assert.equal(PART2_TIMEZONE, 'Africa/Gaborone');
  assert.equal(PART2_RELEASE_ISO, '2026-12-30T22:00:00.000Z');
  assert.equal(PART2_RELEASE_MS, Date.parse('2026-12-31T00:00:00+02:00'));
  assert.equal(PART2_RELEASE_MS, 1798668000000);

  // Countdown tick accuracy (1-second decrements across day/hour/minute/second boundaries)
  const twoDaysBefore = PART2_RELEASE_MS - (2 * 86_400_000 + 3 * 3_600_000 + 4 * 60_000 + 5_000);
  const partsA = formatCountdownParts(getPart2CountdownMs(twoDaysBefore));
  assert.deepEqual(partsA, { days: 2, hours: 3, minutes: 4, seconds: 5 });

  const oneSecLater = formatCountdownParts(getPart2CountdownMs(twoDaysBefore + 1_000));
  assert.deepEqual(oneSecLater, { days: 2, hours: 3, minutes: 4, seconds: 4 });

  const acrossMidnightTick = formatCountdownParts(
    getPart2CountdownMs(PART2_RELEASE_MS - 1_000)
  );
  assert.deepEqual(acrossMidnightTick, { days: 0, hours: 0, minutes: 0, seconds: 1 });
  assert.deepEqual(formatCountdownParts(getPart2CountdownMs(PART2_RELEASE_MS)), {
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
  });

  // ---------------------------------------------------------------------------
  // 3, 4 & 5. Exact Release Boundary Transition & Online Auto-Unlock Simulation
  // ---------------------------------------------------------------------------
  const beforeReleaseMs = PART2_RELEASE_MS - 1;
  const exactReleaseMs = PART2_RELEASE_MS;
  const afterReleaseMs = PART2_RELEASE_MS + 60_000;

  assert.equal(isNewYearPart2Released(beforeReleaseMs), false);
  assert.equal(isNewYearPart2Released(exactReleaseMs), true);
  assert.equal(isNewYearPart2Released(afterReleaseMs), true);

  assert.deepEqual(getActiveWheelRewards(beforeReleaseMs), NEW_YEAR_WHEEL_REWARDS);
  assert.deepEqual(getActiveWheelRewards(exactReleaseMs), NEW_YEAR_PART2_WHEEL_REWARDS);
  assert.deepEqual(getActiveWheelRewards(afterReleaseMs), NEW_YEAR_PART2_WHEEL_REWARDS);

  // Server state transitions deterministically without requiring page reload
  const stateBefore = getPart2ServerState(beforeReleaseMs);
  assert.equal(stateBefore.part2Released, false);
  assert.equal(stateBefore.maxRebirthLevel, 10);
  assert.equal(stateBefore.part2CountdownMs, 1);
  assert.equal(stateBefore.wheelRewards[0].id, 'money_5m');

  const stateExact = getPart2ServerState(exactReleaseMs);
  assert.equal(stateExact.part2Released, true);
  assert.equal(stateExact.maxRebirthLevel, 15);
  assert.equal(stateExact.part2CountdownMs, 0);
  assert.equal(stateExact.wheelRewards[0].id, 'coin_2027');

  const stateAfter = getPart2ServerState(afterReleaseMs);
  assert.equal(stateAfter.part2Released, true);
  assert.equal(stateAfter.maxRebirthLevel, 15);
  assert.equal(stateAfter.wheelRewards.length, 7);

  // ---------------------------------------------------------------------------
  // 6. Part 2 Wheel Exact Rewards & Probabilities (1000 slots = 100.0%)
  // ---------------------------------------------------------------------------
  assert.equal(NEW_YEAR_PART2_WHEEL_REWARDS.length, 7);
  assert.equal(getWheelRewardProbabilitySum(NEW_YEAR_PART2_WHEEL_REWARDS), WHEEL_TOTAL_WEIGHT);
  assert.equal(WHEEL_TOTAL_WEIGHT, 1000);
  const p2PctSum = NEW_YEAR_PART2_WHEEL_REWARDS.reduce((s, r) => s + r.probabilityPercent, 0);
  assert.equal(Math.round(p2PctSum * 10) / 10, 100);

  const expectedPart2Wheel: Record<string, { weight: number; pct: number }> = {
    coin_2027: { weight: 2, pct: 0.2 },
    money_100b: { weight: 650, pct: 65 },
    boost_x10_10m: { weight: 10, pct: 1 },
    boost_x5_10m: { weight: 50, pct: 5 },
    fireworks_1000: { weight: 233, pct: 23.3 },
    coin_2027_movies: { weight: 5, pct: 0.5 },
    fireworks_10000: { weight: 50, pct: 5 },
  };
  for (const [id, spec] of Object.entries(expectedPart2Wheel)) {
    const r = NEW_YEAR_PART2_WHEEL_REWARDS.find((item) => item.id === id);
    assert.ok(r, `Missing Part 2 wheel reward ${id}`);
    assert.equal(r.weight, spec.weight);
    assert.equal(r.probabilityPercent, spec.pct);
  }
  const fw1000 = NEW_YEAR_PART2_WHEEL_REWARDS.find((r) => r.id === 'fireworks_1000')!;
  const fw10000 = NEW_YEAR_PART2_WHEEL_REWARDS.find((r) => r.id === 'fireworks_10000')!;
  assert.ok(fw1000.weight > fw10000.weight, '+1,000 Fireworks (23.3%) must be higher probability than +10,000 Fireworks (5%)');

  // Verify exact roll coverage across [0, 999]
  const part2Counts: Record<string, number> = {};
  for (let roll = 0; roll < WHEEL_TOTAL_WEIGHT; roll += 1) {
    const picked = selectWheelRewardFromRoll(roll, NEW_YEAR_PART2_WHEEL_REWARDS);
    part2Counts[picked.id] = (part2Counts[picked.id] ?? 0) + 1;
  }
  for (const [id, spec] of Object.entries(expectedPart2Wheel)) {
    assert.equal(part2Counts[id], spec.weight, `Exact roll boundary mismatch for ${id}`);
  }
  assert.equal(selectWheelRewardFromRoll(0, NEW_YEAR_PART2_WHEEL_REWARDS).id, 'coin_2027');
  assert.equal(selectWheelRewardFromRoll(1, NEW_YEAR_PART2_WHEEL_REWARDS).id, 'coin_2027');
  assert.equal(selectWheelRewardFromRoll(2, NEW_YEAR_PART2_WHEEL_REWARDS).id, 'money_100b');
  assert.equal(selectWheelRewardFromRoll(999, NEW_YEAR_PART2_WHEEL_REWARDS).id, 'fireworks_10000');

  // ---------------------------------------------------------------------------
  // 7. Temporary Boost Rules (2x / 4x / 5x / 10x — Upgrade/Extend, Never Multiply)
  // ---------------------------------------------------------------------------
  const t0 = afterReleaseMs;
  const evBase = createInitialEventProgress('uid_p2_boost', 'BoostTester');

  const b5 = computeNextTempBoostState(evBase, 5, TEMP_BOOST_DURATION_MS, t0);
  assert.equal(b5.activeBoostMultiplier, 5);
  assert.equal(b5.activeBoostExpiresAtMs, t0 + TEMP_BOOST_DURATION_MS);
  assert.equal(getActiveTempBoostMultiplier(b5, t0 + 1000), 5);

  // Same-tier 5x extends time up to 60m cap (never becomes 25x)
  const b5Ext = computeNextTempBoostState(b5, 5, TEMP_BOOST_DURATION_MS, t0 + 1000);
  assert.equal(b5Ext.activeBoostMultiplier, 5);
  assert.equal(b5Ext.activeBoostExpiresAtMs, b5.activeBoostExpiresAtMs + TEMP_BOOST_DURATION_MS);

  // Higher-tier 10x upgrades 5x -> 10x (never becomes 50x)
  const b10 = computeNextTempBoostState(b5Ext, 10, TEMP_BOOST_DURATION_MS, t0 + 2000);
  assert.equal(b10.activeBoostMultiplier, 10);
  assert.equal(b10.activeBoostExpiresAtMs, t0 + 2000 + TEMP_BOOST_DURATION_MS);

  // Lower-tier 5x or 2x does NOT downgrade active 10x (never becomes 50x or 20x)
  const b10Keep = computeNextTempBoostState(b10, 5, TEMP_BOOST_DURATION_MS, t0 + 5000);
  assert.equal(b10Keep.activeBoostMultiplier, 10);
  assert.equal(b10Keep.activeBoostExpiresAtMs, b10.activeBoostExpiresAtMs);

  // Same-tier 10x extends capped at 60 min (never becomes 100x)
  let capped10 = b10;
  for (let i = 0; i < 10; i += 1) {
    capped10 = computeNextTempBoostState(capped10, 10, TEMP_BOOST_DURATION_MS, t0 + 5000);
  }
  assert.equal(capped10.activeBoostMultiplier, 10);
  assert.ok(capped10.activeBoostExpiresAtMs <= t0 + 5000 + TEMP_BOOST_MAX_STACKED_MS);
  assert.equal(getActiveTempBoostMultiplier(capped10, capped10.activeBoostExpiresAtMs), 1);

  // ---------------------------------------------------------------------------
  // 8. 2027 Coin (5,000x) & 2027 Movies Coin (2,750x) Economy & Leaderboard Sync
  // ---------------------------------------------------------------------------
  const coin2027 = getCoinById('coin_2027');
  const coinMovies = getCoinById('coin_2027_movies');
  assert.equal(coin2027.id, 'coin_2027');
  assert.equal(coin2027.multiplier, 5000);
  assert.equal(coin2027.isEvent, true);
  assert.equal(coin2027.eventSource, 'wheel');
  assert.equal(coin2027.part2Only, true);

  assert.equal(coinMovies.id, 'coin_2027_movies');
  assert.equal(coinMovies.multiplier, 2750);
  assert.equal(coinMovies.isEvent, true);
  assert.equal(coinMovies.eventSource, 'wheel');
  assert.equal(coinMovies.part2Only, true);

  const p2Save = {
    ...createInitialSave('uid_p2_calc', 'Part2Tester'),
    clickUpgradeLevels: { click_polish: 10 }, // Base click = 0.01 + 10*0.1 = 1.01
    mpsUpgradeLevels: { mps_vault: 1 }, // Base MPS = 3800
    ownedCoinIds: ['bronze_starter', 'coin_2027', 'coin_2027_movies'],
    equippedCoinId: 'coin_2027',
    rebirthCount: 15, // x16
    hasDoubleMoney: true, // x2
  };
  // Click = 1.01 * 5000 * 16 * 2 * 10 (temp boost) = 1,616,000
  assert.equal(getEffectiveClickValue(p2Save, 1, 10), 1_616_000);
  // MPS = 3800 * 5000 * 16 * 2 * 10 = 6,080,000,000
  assert.equal(getEffectiveMps(p2Save, 1, 10), 6_080_000_000);

  const moviesSave = { ...p2Save, equippedCoinId: 'coin_2027_movies' };
  // Click with 2027 Movies (2750x) & 5x boost = 1.01 * 2750 * 16 * 2 * 5 = 444,400
  assert.equal(getEffectiveClickValue(moviesSave, 1, 5), 444_400);
  // MPS with 2027 Movies (2750x) & 5x boost = 3800 * 2750 * 16 * 2 * 5 = 1,672,000,000
  assert.equal(getEffectiveMps(moviesSave, 1, 5), 1_672_000_000);

  // ---------------------------------------------------------------------------
  // 9. Rebirths 11–15 Progression, Exact Costs & Non-Stacking Multipliers
  // ---------------------------------------------------------------------------
  assert.equal(PART1_MAX_REBIRTH_LEVEL, 10);
  assert.equal(MAX_REBIRTH_LEVEL, 15);
  assert.equal(REBIRTH_TIERS.length, 15);
  assert.equal(getMaxRebirthLevelForTime(false), 10);
  assert.equal(getMaxRebirthLevelForTime(true), 15);
  assert.equal(getRebirthTiersForRelease(false).length, 10);
  assert.equal(getRebirthTiersForRelease(true).length, 15);

  const expectedPart2Rebirths = [
    { level: 11, requiredMoney: 100_000_000_000_000, multiplier: 12 }, // $100T -> x12
    { level: 12, requiredMoney: 1_000_000_000_000_000, multiplier: 13 }, // $1Qa -> x13
    { level: 13, requiredMoney: 10_000_000_000_000_000, multiplier: 14 }, // $10Qa -> x14
    { level: 14, requiredMoney: 100_000_000_000_000_000, multiplier: 15 }, // $100Qa -> x15
    { level: 15, requiredMoney: 1_000_000_000_000_000_000, multiplier: 16 }, // $1Qi -> x16
  ];
  for (const tier of expectedPart2Rebirths) {
    assert.equal(getRebirthMultiplier(tier.level), tier.multiplier);
    assert.equal(getNextRebirthThreshold(tier.level - 1, MAX_REBIRTH_LEVEL), tier.requiredMoney);
    const next = getNextRebirthTier(tier.level - 1, MAX_REBIRTH_LEVEL);
    assert.ok(next);
    assert.equal(next.level, tier.level);
    assert.equal(next.requiredMoney, tier.requiredMoney);
    assert.equal(next.multiplier, tier.multiplier);
  }
  // Pre-release blocks level 10 -> 11; post-release blocks level 15 -> 16
  assert.equal(isMaxRebirthLevel(10, getMaxRebirthLevelForTime(false)), true);
  assert.equal(getNextRebirthTier(10, getMaxRebirthLevelForTime(false)), null);
  assert.equal(isMaxRebirthLevel(14, getMaxRebirthLevelForTime(true)), false);
  assert.equal(isMaxRebirthLevel(15, getMaxRebirthLevelForTime(true)), true);
  assert.equal(getNextRebirthTier(15, getMaxRebirthLevelForTime(true)), null);
  assert.equal(getRebirthMultiplier(16), 16);

  // ---------------------------------------------------------------------------
  // 10 & 11. Live Server Clock Anti-Bypass, Wheel Pool & Rebirth 11 Gate + Part 1 Preservation
  // ---------------------------------------------------------------------------
  const statusRes = await nativeFetch('http://127.0.0.1:3000/api/event/status', {
    headers: {
      // Attempt client-side clock spoof headers (server must ignore them completely)
      'X-Client-Time': String(PART2_RELEASE_MS + 86_400_000),
      Date: 'Fri, 01 Jan 2027 00:00:00 GMT',
    },
  });
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as {
    ok: boolean;
    serverTimeMs: number;
    part2Released: boolean;
    part2ReleaseIso: string;
    part2ReleaseMs: number;
    part2Timezone: string;
    part2CountdownMs: number;
    maxRebirthLevel: number;
    wheelRewards: Array<{ id: string }>;
    part2WheelRewards: Array<{ id: string }>;
  };
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.part2ReleaseIso, PART2_RELEASE_ISO);
  assert.equal(statusJson.part2ReleaseMs, PART2_RELEASE_MS);
  assert.equal(statusJson.part2Timezone, 'Africa/Gaborone');
  assert.equal(statusJson.part2WheelRewards.length, 7);

  const serverIsBeforeRelease = statusJson.serverTimeMs < PART2_RELEASE_MS;
  assert.equal(statusJson.part2Released, !serverIsBeforeRelease);
  assert.equal(statusJson.maxRebirthLevel, serverIsBeforeRelease ? 10 : 15);
  assert.equal(
    statusJson.wheelRewards[0].id,
    serverIsBeforeRelease ? 'money_5m' : 'coin_2027',
    'Live server /api/event/status must ignore client time spoofing'
  );

  // Verify ALL_WHEEL_REWARDS preserves all 7 Part 1 rewards + all 7 Part 2 rewards (14 unique IDs)
  assert.equal(ALL_WHEEL_REWARDS.length, 14);
  assert.equal(new Set(ALL_WHEEL_REWARDS.map((r) => r.id)).size, 14);
  assert.ok(COINS.some((c) => c.id === 'firework_coin' && !c.part2Only));
  assert.ok(COINS.some((c) => c.id === 'galaxy_blast_coin' && !c.part2Only));

  // Verify live Firestore preservation of junior_owner & Part 1 event stats
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId: string;
    firestoreDatabaseId: string;
  };
  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

  const ownerRes = await nativeFetch(`${firestoreBase}/usernames/junior_owner`);
  assert.equal(ownerRes.status, 200, 'junior_owner claim must remain preserved');

  // ---------------------------------------------------------------------------
  // 12. Live Authenticated Server & Firestore Rules Gate Tests (Isolated Temp Account)
  // ---------------------------------------------------------------------------
  if (serverIsBeforeRelease) {
    const { updateDoc } = await import('firebase/firestore');
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const email = `e2e.part2.${suffix}@example.com`;
    const password = 'part2_gate_pass_2027';
    const username = `e2e_p2_${suffix}`.slice(0, 20);
    let testUser: User | null = null;
    let uid = '';
    let emailHash = '';

    const seedState = async (rebirthCount: number, balance: number, maxLifetime: number) => {
      const now = Date.now();
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'players', uid),
        {
          ownerId: uid,
          username,
          balance,
          runEarnings: balance,
          lifetimeEarnings: maxLifetime,
          maxLifetimeEarnings: maxLifetime,
          totalClicks: 50,
          clickUpgradeLevels: {},
          mpsUpgradeLevels: {},
          ownedCoinIds: ['bronze_starter'],
          equippedCoinId: 'bronze_starter',
          claimedAchievementIds: [],
          rebirthCount,
          loginStreak: 1,
          lastDailyClaimDate: '',
          isVerifiedOwner: false,
          hasDoubleMoney: false,
          premiumPurchases: [],
          moneyPerSecond: 0,
          lastSavedAtMs: now,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(
        doc(db, 'leaderboard', uid),
        {
          userId: uid,
          username,
          lifetimeEarnings: maxLifetime,
          maxLifetimeEarnings: maxLifetime,
          moneyPerSecond: 0,
          rebirthCount,
          equippedCoinId: 'bronze_starter',
          coinsOwned: 1,
          isVerifiedOwner: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await batch.commit();
    };

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      testUser = cred.user;
      uid = testUser.uid;
      emailHash = await sha256EmailHex(email);

      await createRegisteredAccount({
        user: testUser,
        username,
        password,
        confirmPassword: password,
        isServerVerifiedOwner: false,
      });

      // Step cleanly through Part 1 Rebirths 1..10
      for (let lvl = 1; lvl <= 10; lvl += 1) {
        const tier = REBIRTH_TIERS[lvl - 1];
        await seedState(lvl - 1, tier.requiredMoney, tier.requiredMoney);
        const r = await performRebirthOnServer(lvl - 1);
        assert.equal(r.ok, true, `Rebirth ${lvl} failed: ${r.reason || ''}`);
      }

      // Fund $100T for Rebirth 11 attempt (exceeds $1B wheel cost too)
      await seedState(10, 100_000_000_000_000, 100_000_000_000_000);

      // Pre-release: Server must block Rebirth 11 even with $100T balance
      const reb11Res = await performRebirthOnServer(10);
      assert.equal(reb11Res.ok, false);
      assert.equal(reb11Res.code, 'max_rebirth');

      // Pre-release: Server wheel spin must return Part 1 reward (never coin_2027/coin_2027_movies/100B)
      const spinRes = await spinNewYearWheel();
      assert.equal(spinRes.ok, true, `Expected live wheel spin to succeed: ${spinRes.reason || ''}`);
      assert.equal(spinRes.part2Released, false);
      assert.ok(spinRes.reward);
      assert.ok(
        NEW_YEAR_WHEEL_REWARDS.some((r) => r.id === spinRes.reward!.id),
        `Pre-release spin returned unexpected reward ${spinRes.reward!.id}`
      );

      // Pre-release: Firestore rules must reject self-granting coin_2027 / coin_2027_movies or rebirthCount 11
      const coin2027Blocked = await updateDoc(doc(db, 'players', uid), {
        ownedCoinIds: ['bronze_starter', 'coin_2027'],
        updatedAt: serverTimestamp(),
      })
        .then(() => false)
        .catch(() => true);
      assert.equal(coin2027Blocked, true, 'Firestore rules must reject pre-release coin_2027 write');

      const moviesBlocked = await updateDoc(doc(db, 'players', uid), {
        ownedCoinIds: ['bronze_starter', 'coin_2027_movies'],
        updatedAt: serverTimestamp(),
      })
        .then(() => false)
        .catch(() => true);
      assert.equal(moviesBlocked, true, 'Firestore rules must reject pre-release coin_2027_movies write');

      const rebRuleBlocked = await updateDoc(doc(db, 'players', uid), {
        rebirthCount: 11,
        updatedAt: serverTimestamp(),
      })
        .then(() => false)
        .catch(() => true);
      assert.equal(rebRuleBlocked, true, 'Firestore rules must reject pre-release rebirthCount 11');

      // Verify existing Part 1 player doc remains readable and intact
      const snap = await getDoc(doc(db, 'players', uid));
      assert.ok(snap.exists());
      assert.equal(snap.data().rebirthCount, 10);
    } finally {
      const cleanup: Array<Promise<unknown>> = [];
      if (uid) {
        cleanup.push(deleteDoc(doc(db, 'players', uid)));
        cleanup.push(deleteDoc(doc(db, 'leaderboard', uid)));
        cleanup.push(deleteDoc(doc(db, 'accounts', uid)));
        cleanup.push(deleteDoc(doc(db, 'usernames', username.toLowerCase())));
      }
      if (emailHash) {
        cleanup.push(deleteDoc(doc(db, 'emailIndex', emailHash)));
      }
      await Promise.allSettled(cleanup);
      if (testUser) {
        await deleteUser(testUser).catch(() => undefined);
      }
      await signOut(auth).catch(() => undefined);
    }
  }

  console.log('PASS: All New Year Part 2 release, countdown, wheel, coin, rebirth 11-15, security, and preservation checks succeeded.');
  process.exit(0);
}

run().catch((err) => {
  console.error('New Year Part 2 test failed:', err);
  process.exit(1);
});
