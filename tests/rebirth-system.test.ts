import assert from 'node:assert/strict';
import { deleteUser, signOut, type User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';

// Route relative /api/* requests in Node to the live Express server on port 3000
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === 'string' && input.startsWith('/')) {
    return nativeFetch(`http://127.0.0.1:3000${input}`, init);
  }
  return nativeFetch(input, init);
};

const EXPECTED_TIERS = [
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
] as const;

async function run() {
  const { auth, createUserWithEmailAndPassword, db } = await import('../src/lib/firebase.ts');
  const { createRegisteredAccount, sha256EmailHex } = await import('../src/lib/authService.ts');
  const { loadPlayerCloudSave, performRebirthOnServer } = await import('../src/lib/cloudSync.ts');
  const {
    MAX_REBIRTH_LEVEL,
    PART1_MAX_REBIRTH_LEVEL,
    REBIRTH_TIERS,
    createInitialSave,
    getEffectiveClickValue,
    getEffectiveMps,
    getMaxRebirthLevelForTime,
    getNextRebirthThreshold,
    getNextRebirthTier,
    getRebirthMultiplier,
    getRebirthTiersForRelease,
    getScaledDailyReward,
    isMaxRebirthLevel,
  } = await import('../src/game/economy.ts');

  // ---------------------------------------------------------------------------
  // 1. Exact Part 1 (10) & Part 2 (15) Tier Configuration & Non-Stacking Multiplier Math
  // ---------------------------------------------------------------------------
  assert.equal(PART1_MAX_REBIRTH_LEVEL, 10);
  assert.equal(MAX_REBIRTH_LEVEL, 15);
  assert.equal(REBIRTH_TIERS.length, 15);
  assert.equal(getMaxRebirthLevelForTime(false), 10);
  assert.equal(getMaxRebirthLevelForTime(true), 15);
  assert.equal(getRebirthTiersForRelease(false).length, 10);
  assert.equal(getRebirthTiersForRelease(true).length, 15);
  assert.deepEqual(
    getRebirthTiersForRelease(false).map((t) => ({
      level: t.level,
      requiredMoney: t.requiredMoney,
      multiplier: t.multiplier,
    })),
    EXPECTED_TIERS
  );

  assert.equal(getRebirthMultiplier(-5), 1);
  assert.equal(getRebirthMultiplier(0), 1);
  assert.equal(isMaxRebirthLevel(0, PART1_MAX_REBIRTH_LEVEL), false);
  assert.equal(isMaxRebirthLevel(9, PART1_MAX_REBIRTH_LEVEL), false);
  assert.equal(isMaxRebirthLevel(10, PART1_MAX_REBIRTH_LEVEL), true);
  assert.equal(isMaxRebirthLevel(14), false);
  assert.equal(isMaxRebirthLevel(15), true);
  assert.equal(getNextRebirthTier(10, PART1_MAX_REBIRTH_LEVEL), null);
  assert.equal(getNextRebirthTier(15), null);
  assert.equal(getNextRebirthTier(99), null);

  for (const tier of EXPECTED_TIERS) {
    assert.equal(getRebirthMultiplier(tier.level), tier.multiplier);
    assert.equal(getNextRebirthThreshold(tier.level - 1, PART1_MAX_REBIRTH_LEVEL), tier.requiredMoney);
    const nextTier = getNextRebirthTier(tier.level - 1, PART1_MAX_REBIRTH_LEVEL);
    assert.ok(nextTier);
    assert.equal(nextTier.level, tier.level);
    assert.equal(nextTier.requiredMoney, tier.requiredMoney);
    assert.equal(nextTier.multiplier, tier.multiplier);
  }
  // Ensure multipliers follow +1x up to x16 (Level 15) and never stack past x16
  assert.equal(getRebirthMultiplier(11), 12);
  assert.equal(getRebirthMultiplier(15), 16);
  assert.equal(getRebirthMultiplier(25), 16);
  assert.equal(getRebirthMultiplier(999), 16);

  // Verify rebirth multiplier applies accurately to click, MPS, and daily rewards
  // alongside coins (Firework Coin 750x), 2x pass, and active temp boosts (2x/4x)
  const baseSample = {
    ...createInitialSave('unit_rebirth_uid', 'unit_rebirth'),
    equippedCoinId: 'firework_coin',
    ownedCoinIds: ['bronze_starter', 'firework_coin'],
    clickUpgradeLevels: { click_polish: 5 },
    mpsUpgradeLevels: { mps_arcade: 4 },
    hasDoubleMoney: true,
    rebirthCount: 0,
  };
  const click0 = getEffectiveClickValue(baseSample, 1, 2);
  const mps0 = getEffectiveMps(baseSample, 1, 2);
  const daily0 = getScaledDailyReward(0, 0, 1);

  for (const tier of EXPECTED_TIERS) {
    const withTier = { ...baseSample, rebirthCount: tier.level };
    assert.equal(
      getEffectiveClickValue(withTier, 1, 2),
      Math.round(click0 * tier.multiplier * 10000) / 10000,
      `Click multiplier mismatch at Rebirth ${tier.level}`
    );
    assert.equal(
      getEffectiveMps(withTier, 1, 2),
      Math.round(mps0 * tier.multiplier * 10000) / 10000,
      `MPS multiplier mismatch at Rebirth ${tier.level}`
    );
    assert.equal(
      getScaledDailyReward(0, tier.level, 1),
      Math.round(daily0 * tier.multiplier * 100) / 100,
      `Daily reward multiplier mismatch at Rebirth ${tier.level}`
    );
  }

  // ---------------------------------------------------------------------------
  // 2. Unauthenticated backend security check
  // ---------------------------------------------------------------------------
  const unauthRes = await nativeFetch('http://127.0.0.1:3000/api/rebirth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedCurrentRebirthCount: 0 }),
  });
  assert.equal(unauthRes.status, 401, 'Unauthenticated /api/rebirth must return 401');

  // ---------------------------------------------------------------------------
  // 3. Full Live Backend E2E: All 10 Rebirth Levels + Security/Replay/Cap
  //    Uses an isolated temporary account (e2e_reb_*) — never touches real players.
  // ---------------------------------------------------------------------------
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const email = `e2e.rebirth.${suffix}@example.com`;
  const password = 'rebirth_test_pass_2027';
  const username = `e2e_reb_${suffix}`.slice(0, 20);
  let testUser: User | null = null;
  let uid = '';
  let emailHash = '';
  const cleanupErrors: string[] = [];

  const seedBalanceAndUpgrades = async (params: {
    rebirthCount: number;
    balance: number;
    lifetimeEarnings: number;
    maxLifetimeEarnings: number;
  }) => {
    const now = Date.now();
    const playerRef = doc(db, 'players', uid);
    const lbRef = doc(db, 'leaderboard', uid);
    const batch = writeBatch(db);
    batch.set(
      playerRef,
      {
        ownerId: uid,
        username,
        balance: params.balance,
        runEarnings: params.balance,
        lifetimeEarnings: params.lifetimeEarnings,
        maxLifetimeEarnings: params.maxLifetimeEarnings,
        totalClicks: 123,
        clickUpgradeLevels: { click_polish: 2 },
        mpsUpgradeLevels: { mps_arcade: 3 },
        ownedCoinIds: ['bronze_starter', 'gold_sovereign'],
        equippedCoinId: 'gold_sovereign',
        claimedAchievementIds: [],
        rebirthCount: params.rebirthCount,
        loginStreak: 2,
        lastDailyClaimDate: '',
        isVerifiedOwner: false,
        hasDoubleMoney: false,
        premiumPurchases: [],
        moneyPerSecond: 100,
        lastSavedAtMs: now,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    batch.set(
      lbRef,
      {
        userId: uid,
        username,
        lifetimeEarnings: params.lifetimeEarnings,
        maxLifetimeEarnings: params.maxLifetimeEarnings,
        moneyPerSecond: 100,
        rebirthCount: params.rebirthCount,
        equippedCoinId: 'gold_sovereign',
        coinsOwned: 2,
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

    // Reject insufficient money for Rebirth 1 ($9,999 < $10,000)
    await seedBalanceAndUpgrades({
      rebirthCount: 0,
      balance: 9_999,
      lifetimeEarnings: 9_999,
      maxLifetimeEarnings: 9_999,
    });
    const insufficientRes = await performRebirthOnServer(0);
    assert.equal(insufficientRes.ok, false, 'Rebirth 1 must reject balance below $10K');
    assert.equal(insufficientRes.code, 'insufficient_money');

    // Step through ALL 10 rebirth tiers sequentially
    let runningLifetime = 10_000;
    for (const tier of EXPECTED_TIERS) {
      runningLifetime = Math.max(runningLifetime, tier.requiredMoney);
      await seedBalanceAndUpgrades({
        rebirthCount: tier.level - 1,
        balance: tier.requiredMoney,
        lifetimeEarnings: runningLifetime,
        maxLifetimeEarnings: runningLifetime,
      });

      if (tier.level === 1) {
        // Test concurrent duplicate request protection on Rebirth 1
        const [rA, rB] = await Promise.all([
          performRebirthOnServer(0),
          performRebirthOnServer(0),
        ]);
        const okCount = [rA, rB].filter((r) => r.ok).length;
        assert.equal(okCount, 1, 'Concurrent dual-click must execute exactly ONE rebirth');
        const winner = rA.ok ? rA : rB;
        assert.equal(winner.rebirthCount, 1);
        assert.equal(winner.rebirthMultiplier, 2);

        // Stale replay must be rejected
        const replayRes = await performRebirthOnServer(0);
        assert.equal(replayRes.ok, false, 'Stale expectedCurrentRebirthCount must be rejected');
        assert.equal(replayRes.code, 'already_rebirthed');
      } else {
        const res = await performRebirthOnServer(tier.level - 1);
        assert.equal(res.ok, true, `Rebirth ${tier.level} must succeed at exact requirement ${tier.requiredMoney}: ${res.reason || ''}`);
        assert.equal(res.rebirthCount, tier.level);
        assert.equal(res.rebirthMultiplier, tier.multiplier);
        assert.equal(res.isMaxRebirth, tier.level === 10);
      }

      // Verify Firestore players/{uid} and leaderboard/{uid} atomically persisted
      const [playerSnap, lbSnap] = await Promise.all([
        getDoc(doc(db, 'players', uid)),
        getDoc(doc(db, 'leaderboard', uid)),
      ]);
      assert.ok(playerSnap.exists());
      assert.ok(lbSnap.exists());
      const p = playerSnap.data();
      const lb = lbSnap.data();

      assert.equal(p.rebirthCount, tier.level, `players/${uid}.rebirthCount`);
      assert.equal(p.balance, 0, 'balance must reset to 0');
      assert.equal(p.runEarnings, 0, 'runEarnings must reset to 0');
      assert.deepEqual(p.clickUpgradeLevels, {}, 'clickUpgradeLevels must reset');
      assert.deepEqual(p.mpsUpgradeLevels, {}, 'mpsUpgradeLevels must reset');
      assert.equal(p.moneyPerSecond, 0, 'moneyPerSecond must reset to 0');
      assert.equal(p.maxLifetimeEarnings, runningLifetime, 'maxLifetimeEarnings must be preserved');
      assert.equal(p.totalClicks, 123, 'totalClicks must be preserved');
      assert.deepEqual(p.ownedCoinIds, ['bronze_starter', 'gold_sovereign'], 'ownedCoinIds must be preserved');
      assert.equal(p.equippedCoinId, 'gold_sovereign', 'equippedCoinId must be preserved');

      assert.equal(lb.rebirthCount, tier.level, `leaderboard/${uid}.rebirthCount`);
      assert.equal(lb.moneyPerSecond, 0, `leaderboard/${uid}.moneyPerSecond`);
      assert.equal(lb.maxLifetimeEarnings, runningLifetime, `leaderboard/${uid}.maxLifetimeEarnings`);
    }

    // Verify Rebirth 11 is blocked even with massive balance ($100T)
    await seedBalanceAndUpgrades({
      rebirthCount: 10,
      balance: 100_000_000_000_000,
      lifetimeEarnings: 100_000_000_000_000,
      maxLifetimeEarnings: 100_000_000_000_000,
    });
    const overCapRes = await performRebirthOnServer(10);
    assert.equal(overCapRes.ok, false, 'Rebirth 11 must be blocked at MAX REBIRTH (10)');
    assert.equal(overCapRes.code, 'max_rebirth');

    // Verify reload via loadPlayerCloudSave keeps Rebirth 10 intact
    const reloaded = await loadPlayerCloudSave(uid);
    assert.ok(reloaded);
    assert.equal(reloaded.rebirthCount, 10);
    assert.equal(getRebirthMultiplier(reloaded.rebirthCount), 11);

    // Reject direct client attempt to tamper rebirthCount above 10 in Firestore rules
    const tamperBlocked = await seedBalanceAndUpgrades({
      rebirthCount: 11,
      balance: 0,
      lifetimeEarnings: 100_000_000_000_000,
      maxLifetimeEarnings: 100_000_000_000_000,
    })
      .then(() => false)
      .catch(() => true);
    assert.equal(tamperBlocked, true, 'Firestore rules must reject writing rebirthCount > 10');

    console.log('PASS: All 10 rebirth levels, exact multipliers (x2..x11), resets, persistence, replay/concurrency protection, MAX REBIRTH cap, and Firestore rule check succeeded.');
  } finally {
    const deleteTasks: Array<Promise<unknown>> = [];
    if (uid) {
      deleteTasks.push(deleteDoc(doc(db, 'players', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'leaderboard', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'users', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'usernames', username.toLowerCase())));
    }
    if (emailHash) {
      deleteTasks.push(deleteDoc(doc(db, 'emailIndex', emailHash)));
    }
    const settled = await Promise.allSettled(deleteTasks);
    for (const s of settled) {
      if (s.status === 'rejected') {
        cleanupErrors.push(String(s.reason));
      }
    }
    if (testUser) {
      await deleteUser(testUser).catch((err) => cleanupErrors.push(String(err)));
    }
    await signOut(auth).catch(() => undefined);
    if (cleanupErrors.length > 0) {
      console.warn('Cleanup warnings:', cleanupErrors);
    }
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
