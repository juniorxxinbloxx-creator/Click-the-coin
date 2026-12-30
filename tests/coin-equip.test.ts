import assert from 'node:assert/strict';
import {
  deleteUser,
  signOut,
  type User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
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

async function run() {
  const { auth, createUserWithEmailAndPassword, db } = await import('../src/lib/firebase.ts');
  const { createRegisteredAccount, sha256EmailHex } = await import('../src/lib/authService.ts');
  const { equipCoinOnServer, loadPlayerCloudSave, syncPlayerAndLeaderboard } = await import(
    '../src/lib/cloudSync.ts'
  );
  const {
    COINS,
    EVENT_COIN_IDS,
    EVENT_COINS,
    EVENT_SHOP_COINS,
    getCoinById,
    getEffectiveClickValue,
    getEffectiveMps,
    REGULAR_COINS,
  } = await import('../src/game/economy.ts');
  const { NEW_YEAR_WHEEL_REWARDS, createInitialEventProgress } = await import(
    '../src/game/newYearEvent.ts'
  );

  // ---------------------------------------------------------------------------
  // 1. Catalog Integrity & Registration Checks
  // ---------------------------------------------------------------------------
  const seenIds = new Set<string>();
  for (const c of COINS) {
    assert.match(c.id, /^[a-z0-9_]{3,40}$/, `Coin ID ${c.id} must satisfy Firestore regex`);
    assert.equal(seenIds.has(c.id), false, `Duplicate coin ID detected: ${c.id}`);
    seenIds.add(c.id);
  }
  const fireworkDef = getCoinById('firework_coin');
  assert.equal(fireworkDef.id, 'firework_coin');
  assert.equal(fireworkDef.multiplier, 750);
  assert.equal(fireworkDef.isEvent, true);
  assert.equal(fireworkDef.eventSource, 'wheel');
  assert.equal(EVENT_COIN_IDS.has('firework_coin'), true);
  assert.equal(EVENT_COINS.some((c) => c.id === 'firework_coin'), true);
  assert.equal(
    NEW_YEAR_WHEEL_REWARDS.some((r) => r.kind === 'coin' && r.coinId === 'firework_coin'),
    true,
    'Firework Coin must be wired to the New Year Wheel reward table'
  );
  assert.equal(EVENT_SHOP_COINS.length, 7, 'All 7 New Year event shop coins must exist');

  // ---------------------------------------------------------------------------
  // 2. Unauthenticated backend security check
  // ---------------------------------------------------------------------------
  const unauthRes = await nativeFetch('http://127.0.0.1:3000/api/coins/equip', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coinId: 'firework_coin' }),
  });
  assert.equal(unauthRes.status, 401, 'Unauthenticated /api/coins/equip must return 401');

  // ---------------------------------------------------------------------------
  // 3. Real End-to-End Test Using Isolated Temporary Account (e2e_equip_*)
  //    Never touches junior_owner, llxincoin, or any real player account.
  // ---------------------------------------------------------------------------
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  const email = `e2e.equip.${suffix}@example.com`;
  const password = 'equip_test_pass_2027';
  const username = `e2e_eq_${suffix}`.slice(0, 20);
  let testUser: User | null = null;
  let uid = '';
  let emailHash = '';
  let cleanupErrors: string[] = [];

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    testUser = cred.user;
    uid = testUser.uid;
    emailHash = await sha256EmailHex(email);

    const created = await createRegisteredAccount({
      user: testUser,
      username,
      password,
      confirmPassword: password,
      isServerVerifiedOwner: false,
    });
    assert.ok(created.saved.ownerId === uid);

    // Give the test account passive MPS upgrades so multiplier changes are directly measurable
    const upgradedSave = {
      ...created.saved,
      mpsUpgradeLevels: { mps_arcade: 10 }, // base MPS = 450
      clickUpgradeLevels: { click_polish: 10 }, // base click = 1.01
      balance: 10_000,
      lifetimeEarnings: 10_000,
      maxLifetimeEarnings: 10_000,
      runEarnings: 10_000,
      totalClicks: 25,
    };
    await syncPlayerAndLeaderboard({
      previous: created.saved,
      next: upgradedSave,
      isNewCloudDoc: false,
      eventMultiplier: 1,
      tempBoostMultiplier: 1,
    });

    // Reject unknown coin ID (400)
    const badIdRes = await equipCoinOnServer('does_not_exist_coin');
    assert.equal(badIdRes.ok, false, 'Unknown coin ID must be rejected');

    // Reject unowned coin (firework_coin NOT owned yet -> 403)
    const unownedRes = await equipCoinOnServer('firework_coin');
    assert.equal(unownedRes.ok, false, 'Unowned Firework Coin must be rejected by server');
    assert.match(unownedRes.reason || '', /don't own/i);

    // -------------------------------------------------------------------------
    // REPRODUCE llxincoin's EXACT BUG SCENARIO:
    //   firework_coin IS in newYearEvent/{uid}.ownedEventCoinIds (wheel win),
    //   but MISSING from players/{uid}.ownedCoinIds!
    // -------------------------------------------------------------------------
    const evProgress = {
      ...createInitialEventProgress(uid, username),
      ownedEventCoinIds: ['firework_coin'],
    };
    await setDoc(doc(db, 'newYearEvent', uid), {
      userId: evProgress.userId,
      username: evProgress.username,
      fireworksBalance: 0,
      totalFireworksEarned: 0,
      totalFireworksSpent: 0,
      validatedEventClicks: 0,
      rewardedClickCycles: 0,
      ownedEventCoinIds: ['firework_coin'],
      wheelSpinsCount: 1,
      wheelRewardCounts: { coin_firework: 1 },
      activeBoostMultiplier: 1,
      activeBoostStartedAtMs: 0,
      activeBoostExpiresAtMs: 0,
      lastClickRecordedAtMs: 0,
      lastSpinAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });

    // Confirm precondition: players/{uid}.ownedCoinIds does NOT contain firework_coin yet
    const prePlayer = await loadPlayerCloudSave(uid);
    assert.ok(prePlayer);
    assert.equal(prePlayer.ownedCoinIds.includes('firework_coin'), false);

    // Equip Firework Coin via real backend endpoint -> MUST succeed, reconcile, save & update MPS x750!
    const fwRes = await equipCoinOnServer('firework_coin');
    assert.equal(fwRes.ok, true, `Firework Coin equip must succeed: ${fwRes.reason || ''}`);
    assert.equal(fwRes.equippedCoinId, 'firework_coin');
    assert.equal(fwRes.reconciledFromEvent, true, 'Server must reconcile missing firework_coin from newYearEvent');
    assert.equal(fwRes.multiplier, 750);
    assert.ok(fwRes.ownedCoinIds?.includes('firework_coin'));

    const expectedBaseMps = getEffectiveMps({ ...upgradedSave, equippedCoinId: 'bronze_starter' }, 1, 1);
    const expectedFwMps = getEffectiveMps({ ...upgradedSave, equippedCoinId: 'firework_coin' }, 1, 1);
    assert.equal(fwRes.moneyPerSecond, expectedFwMps);
    assert.equal(expectedFwMps, expectedBaseMps * 750);
    assert.equal(
      getEffectiveClickValue({ ...upgradedSave, equippedCoinId: 'firework_coin' }, 1, 1),
      Math.round(getEffectiveClickValue({ ...upgradedSave, equippedCoinId: 'bronze_starter' }, 1, 1) * 750 * 10000) / 10000
    );

    // Verify persistence across fresh Firestore reads (simulates refresh / re-login)
    const afterFwSave = await loadPlayerCloudSave(uid);
    assert.ok(afterFwSave);
    assert.equal(afterFwSave.equippedCoinId, 'firework_coin');
    assert.equal(afterFwSave.ownedCoinIds.includes('firework_coin'), true);
    assert.equal(afterFwSave.balance, 10_000, 'Equipping must NEVER alter player balance');
    assert.equal(afterFwSave.lifetimeEarnings, 10_000, 'Equipping must NEVER alter lifetimeEarnings');
    assert.equal(afterFwSave.totalClicks, 25, 'Equipping must NEVER alter totalClicks');

    const afterFwLb = await getDoc(doc(db, 'leaderboard', uid));
    assert.equal(afterFwLb.exists(), true);
    assert.equal(afterFwLb.data()?.equippedCoinId, 'firework_coin');
    assert.equal(afterFwLb.data()?.moneyPerSecond, expectedFwMps);
    assert.equal(afterFwLb.data()?.coinsOwned, afterFwSave.ownedCoinIds.length);

    // Verify background syncPlayerAndLeaderboard keeps firework_coin equipped & never wipes it
    const syncAfterEquip = await syncPlayerAndLeaderboard({
      previous: afterFwSave,
      next: { ...afterFwSave, totalClicks: 26, lastSavedAtMs: Date.now() },
      isNewCloudDoc: false,
      eventMultiplier: 1,
      tempBoostMultiplier: 1,
    });
    assert.equal(syncAfterEquip.saved.equippedCoinId, 'firework_coin');
    assert.equal(syncAfterEquip.saved.ownedCoinIds.includes('firework_coin'), true);

    // -------------------------------------------------------------------------
    // REGRESSION: Equip & Unequip ALL normal coins (9) + ALL 7 event shop coins + Firework Coin
    // -------------------------------------------------------------------------
    const allNormalIds = REGULAR_COINS.map((c) => c.id);
    const allEventShopIds = EVENT_SHOP_COINS.map((c) => c.id);
    const allTestCoinIds = Array.from(new Set([...allNormalIds, ...allEventShopIds, 'firework_coin']));

    const seedBatch = writeBatch(db);
    seedBatch.update(doc(db, 'players', uid), {
      ownedCoinIds: allTestCoinIds,
      updatedAt: serverTimestamp(),
    });
    seedBatch.update(doc(db, 'leaderboard', uid), {
      coinsOwned: allTestCoinIds.length,
      updatedAt: serverTimestamp(),
    });
    await seedBatch.commit();

    for (const coinId of allTestCoinIds) {
      const def = getCoinById(coinId);
      const eqRes = await equipCoinOnServer(coinId);
      assert.equal(eqRes.ok, true, `Failed equipping ${coinId}: ${eqRes.reason || ''}`);
      assert.equal(eqRes.equippedCoinId, coinId);
      const expectedMps = getEffectiveMps({ ...upgradedSave, equippedCoinId: coinId }, 1, 1);
      assert.equal(eqRes.moneyPerSecond, expectedMps, `MPS mismatch for ${coinId} (${def.multiplier}x)`);
    }

    // Finish by equipping firework_coin again and verifying final persistence
    const finalEq = await equipCoinOnServer('firework_coin');
    assert.equal(finalEq.ok, true);
    assert.equal(finalEq.equippedCoinId, 'firework_coin');

    // Duplicate/concurrent equip calls must not corrupt ownership or balance
    const [dupA, dupB] = await Promise.all([
      equipCoinOnServer('bronze_starter'),
      equipCoinOnServer('firework_coin'),
    ]);
    assert.equal(dupA.ok || dupB.ok, true, 'At least one concurrent equip call must succeed cleanly');
    const finalSave = await loadPlayerCloudSave(uid);
    assert.ok(finalSave);
    assert.equal(finalSave.balance, 10_000);
    assert.equal(finalSave.ownedCoinIds.length, allTestCoinIds.length);
    assert.ok(
      finalSave.equippedCoinId === 'bronze_starter' || finalSave.equippedCoinId === 'firework_coin'
    );

    console.log(
      `Coin equip E2E passed: Firework Coin reconciliation (750x), unowned/invalid rejections, and all ${allNormalIds.length} normal + ${allEventShopIds.length} event shop + Firework Coin equips verified against live backend.`
    );
  } finally {
    // Clean up temporary test docs & auth user completely
    if (uid) {
      const paths: Array<[string, string]> = [
        ['newYearEvent', uid],
        ['leaderboard', uid],
        ['players', uid],
        ['accounts', uid],
        ['usernames', username.toLowerCase()],
      ];
      if (emailHash) paths.push(['emailRegistry', emailHash]);
      for (const [col, id] of paths) {
        try {
          await deleteDoc(doc(db, col, id));
        } catch (err) {
          cleanupErrors.push(`${col}/${id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    if (testUser) {
      try {
        await deleteUser(testUser);
      } catch (err) {
        cleanupErrors.push(`deleteUser: ${err instanceof Error ? err.message : String(err)}`);
        await signOut(auth).catch(() => {});
      }
    }
    if (cleanupErrors.length > 0) {
      console.warn('Cleanup warnings:', cleanupErrors);
    }
  }

  process.exit(0);
}

run().catch((err) => {
  console.error('Coin equip E2E FAILED:', err);
  process.exit(1);
});
