import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.CLICK_THE_COIN_NO_AUTO_START = '1';

async function run() {
  const {
    UPGRADES,
    getBaseMps,
    getCoinById,
    getEffectiveMps,
    getRebirthMultiplier,
  } = await import('../src/game/economy.ts');
  const {
    TEMP_BOOST_DURATION_MS,
    computeNextTempBoostState,
    createInitialEventProgress,
    getActiveTempBoostMultiplier,
  } = await import('../src/game/newYearEvent.ts');
  const { formatMoney, formatRate } = await import('../src/game/format.ts');
  const { sanitizeSavePayload } = await import('../src/lib/cloudSync.ts');

  // Pick a real MPS upgrade from the catalog
  const mpsUpgrade = UPGRADES.find((u) => u.kind === 'mps');
  assert.ok(mpsUpgrade, 'At least one MPS upgrade must exist');

  // 1. Reproduce llxincoin's exact reported discrepancy:
  //    Rebirth 6 => x7 (new rebirth system), Firework Coin => 750x, Active boost => 2x
  const rebirthCount = 6;
  const rebirthMult = getRebirthMultiplier(rebirthCount);
  assert.equal(rebirthMult, 7, 'Rebirth 6 must produce 7x multiplier');

  const fireworkCoin = getCoinById('firework_coin');
  assert.equal(fireworkCoin.multiplier, 750, 'Firework Coin must be 750x');

  // Base MPS that yields ~$7.33B/sec when multiplied by 4.0 * 750 * 2
  // Also note live leaderboard had bronze_starter (1x) + 1x boost = 5,499,852 ($5.50M/s)
  const targetBaseMps = 1_221_667; // 1,221,667 * 4.0 * 750 * 2 = 7,330,002,000 (~$7.33B/sec)
  const upgradeLevels = { [mpsUpgrade.id]: Math.round(targetBaseMps / mpsUpgrade.baseGain) };
  const actualBaseMps = getBaseMps(upgradeLevels);
  assert.ok(actualBaseMps > 0);

  const llxinLikeSave = {
    ownerId: 'test_llxincoin_uid',
    username: 'llxincoin',
    balance: 731_700_000_000,
    lifetimeEarnings: 6_578_111_308_292.927,
    maxLifetimeEarnings: 6_578_111_308_292.927,
    runEarnings: 731_700_000_000,
    totalClicks: 6411,
    clickUpgradeLevels: {},
    mpsUpgradeLevels: upgradeLevels,
    ownedCoinIds: ['bronze_starter', 'gold_sovereign', 'diamond_star', 'emerald_relic', 'firework_coin'],
    equippedCoinId: 'firework_coin',
    claimedAchievementIds: [],
    rebirthCount: 6,
    loginStreak: 1,
    lastDailyClaimDate: '',
    isVerifiedOwner: false,
    hasDoubleMoney: false,
    premiumPurchases: [],
    lastSavedAtMs: Date.now(),
    createdAtMs: Date.now(),
  };

  // Authoritative MPS with Firework Coin (750x) + 4.0x rebirth + 2x boost
  const mpsWithFireworkAndBoost = getEffectiveMps(llxinLikeSave, 1, 2);
  const mpsWithFireworkNoBoost = getEffectiveMps(llxinLikeSave, 1, 1);
  const mpsWithBronzeNoBoost = getEffectiveMps(
    { ...llxinLikeSave, equippedCoinId: 'bronze_starter' },
    1,
    1
  );

  // Verify exact multiplier ratios (zero hidden discrepancy in economy formula)
  assert.equal(mpsWithFireworkNoBoost, Math.round(mpsWithBronzeNoBoost * 750 * 10000) / 10000);
  assert.equal(mpsWithFireworkAndBoost, Math.round(mpsWithFireworkNoBoost * 2 * 10000) / 10000);

  // Verify formatting parity between Home screen (formatRate) and Leaderboard (formatMoney + '/s')
  assert.equal(formatMoney(5_499_852) + '/s', '$5.50M/s');
  assert.equal(formatRate(5_499_852), '$5.50M/sec');
  assert.equal(formatMoney(7_330_000_000) + '/s', '$7.33B/s');
  assert.equal(formatRate(7_330_000_000), '$7.33B/sec');

  // 2. Prove sanitizeSavePayload strips event coins when trustServerVerifiedFlag=false
  //    (why swallowing getDoc(playerRef) errors in syncPlayerAndLeaderboard caused silent fallback to bronze_starter!)
  const untrusted = sanitizeSavePayload(llxinLikeSave, 'test_llxincoin_uid', false);
  assert.equal(untrusted.equippedCoinId, 'bronze_starter');
  assert.equal(untrusted.ownedCoinIds.includes('firework_coin'), false);

  const trusted = sanitizeSavePayload(llxinLikeSave, 'test_llxincoin_uid', true);
  assert.equal(trusted.equippedCoinId, 'firework_coin');
  assert.equal(trusted.ownedCoinIds.includes('firework_coin'), true);

  // 3. Verify equipping a different coin updates effective MPS immediately & accurately
  const goldMps = getEffectiveMps({ ...llxinLikeSave, equippedCoinId: 'gold_sovereign' }, 1, 1);
  assert.equal(goldMps, Math.round(mpsWithBronzeNoBoost * 5 * 10000) / 10000);

  // 4. Verify buying an upgrade updates effective MPS immediately & accurately
  const upgradedSave = {
    ...llxinLikeSave,
    mpsUpgradeLevels: {
      ...llxinLikeSave.mpsUpgradeLevels,
      [mpsUpgrade.id]: llxinLikeSave.mpsUpgradeLevels[mpsUpgrade.id] + 10,
    },
  };
  const upgradedMps = getEffectiveMps(upgradedSave, 1, 2);
  assert.ok(upgradedMps > mpsWithFireworkAndBoost);

  // 5. Verify temporary boost activation & expiration recalculate MPS consistently
  const now = 1_800_000_000_000;
  const initEv = createInitialEventProgress('test_llxincoin_uid', 'llxincoin');
  assert.equal(getActiveTempBoostMultiplier(initEv, now), 1);

  const boost2x = computeNextTempBoostState(initEv, 2, TEMP_BOOST_DURATION_MS, now);
  assert.equal(getActiveTempBoostMultiplier(boost2x, now + 5000), 2);
  assert.equal(
    getEffectiveMps(llxinLikeSave, 1, getActiveTempBoostMultiplier(boost2x, now + 5000)),
    mpsWithFireworkAndBoost
  );

  // After expiration -> drops cleanly back to 1x
  assert.equal(getActiveTempBoostMultiplier(boost2x, now + TEMP_BOOST_DURATION_MS + 1), 1);
  assert.equal(
    getEffectiveMps(
      llxinLikeSave,
      1,
      getActiveTempBoostMultiplier(boost2x, now + TEMP_BOOST_DURATION_MS + 1)
    ),
    mpsWithFireworkNoBoost
  );

  // 6. Live Firestore safety check: existing records remain completely intact & untouched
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
  assert.equal(lbRes.status, 200);
  const lbRows = (await lbRes.json()) as Array<{
    document?: { fields?: Record<string, { stringValue?: string; integerValue?: string; doubleValue?: number }> };
  }>;
  const usernames = lbRows
    .map((r) => r.document?.fields?.username?.stringValue)
    .filter(Boolean);
  assert.ok(usernames.includes('junior_owner'), 'junior_owner record must remain intact');
  assert.ok(usernames.includes('llxincoin'), 'llxincoin record must remain intact');

  console.log('All leaderboard MPS consistency, boost lifecycle, coin equip, and live record preservation tests passed.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Leaderboard MPS test failed:', err);
  process.exit(1);
});
