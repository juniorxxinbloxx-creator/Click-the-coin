import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.CLICK_THE_COIN_NO_AUTO_START = '1';

async function run() {
  const {
    CLICKS_PER_FIREWORKS_REWARD,
    FIREWORKS_PER_CLICK_CYCLE,
    NEW_YEAR_WHEEL_COST,
    NEW_YEAR_WHEEL_REWARDS,
    TEMP_BOOST_DURATION_MS,
    TEMP_BOOST_MAX_STACKED_MS,
    WHEEL_TOTAL_WEIGHT,
    computeNextTempBoostState,
    createInitialEventProgress,
    getActiveTempBoostMultiplier,
    getRemainingBoostMs,
    isNewYearEventLive,
    selectWheelRewardFromRoll,
  } = await import('../src/game/newYearEvent.ts');
  const { EVENT_COINS, EVENT_SHOP_COINS, getCoinById } = await import('../src/game/economy.ts');

  // 1. Exact 7 New Year's Wheel rewards summing to 1000 (100.0%)
  assert.equal(NEW_YEAR_WHEEL_REWARDS.length, 7, 'Wheel must have exactly 7 rewards');
  const totalWeight = NEW_YEAR_WHEEL_REWARDS.reduce((sum, r) => sum + r.weight, 0);
  const totalPct = NEW_YEAR_WHEEL_REWARDS.reduce((sum, r) => sum + r.probabilityPercent, 0);
  assert.equal(totalWeight, WHEEL_TOTAL_WEIGHT);
  assert.equal(totalWeight, 1000);
  assert.equal(Math.round(totalPct * 10) / 10, 100);
  assert.equal(NEW_YEAR_WHEEL_COST, 1_000_000_000);

  const expectedOdds: Record<string, { weight: number; pct: number }> = {
    money_5m: { weight: 430, pct: 43 },
    coin_firework: { weight: 10, pct: 1 },
    boost_x2_10m: { weight: 85, pct: 8.5 },
    boost_x4_10m: { weight: 40, pct: 4 },
    fireworks_100: { weight: 340, pct: 34 },
    fireworks_500: { weight: 90, pct: 9 },
    coin_galaxy_blast: { weight: 5, pct: 0.5 },
  };
  for (const [id, spec] of Object.entries(expectedOdds)) {
    const reward = NEW_YEAR_WHEEL_REWARDS.find((r) => r.id === id);
    assert.ok(reward, `Missing wheel reward ${id}`);
    assert.equal(reward.weight, spec.weight, `Weight mismatch for ${id}`);
    assert.equal(reward.probabilityPercent, spec.pct, `Percent mismatch for ${id}`);
  }

  // Exact roll boundary mapping across [0, 999]
  const distribution: Record<string, number> = {};
  for (let roll = 0; roll < WHEEL_TOTAL_WEIGHT; roll++) {
    const selected = selectWheelRewardFromRoll(roll);
    distribution[selected.id] = (distribution[selected.id] ?? 0) + 1;
  }
  for (const [id, spec] of Object.entries(expectedOdds)) {
    assert.equal(distribution[id], spec.weight, `Boundary distribution mismatch for ${id}`);
  }

  // 2. Event coin catalog verification (7 shop coins + 1 Part 1 wheel coin + Galaxy Blast both + 2 Part 2 wheel coins)
  assert.equal(EVENT_COINS.filter((c) => !c.part2Only).length, 8);
  assert.equal(EVENT_COINS.length, 10);
  assert.equal(EVENT_SHOP_COINS.length, 7);

  const expectedShopCoins: Record<string, { multiplier: number; fwPrice: number; source: string }> = {
    sparkler_coin: { multiplier: 50, fwPrice: 500, source: 'shop' },
    rocket_coin: { multiplier: 100, fwPrice: 1000, source: 'shop' },
    firecracker_coin: { multiplier: 200, fwPrice: 2500, source: 'shop' },
    gorilla_bomb_coin: { multiplier: 350, fwPrice: 5000, source: 'shop' },
    comet_coin: { multiplier: 500, fwPrice: 10000, source: 'shop' },
    supernova_coin: { multiplier: 1000, fwPrice: 25000, source: 'shop' },
    galaxy_blast_coin: { multiplier: 2500, fwPrice: 75000, source: 'both' },
  };
  for (const [id, spec] of Object.entries(expectedShopCoins)) {
    const coin = getCoinById(id);
    assert.ok(coin, `Missing event coin ${id}`);
    assert.equal(coin.isEvent, true);
    assert.equal(coin.multiplier, spec.multiplier);
    assert.equal(coin.fireworksPrice, spec.fwPrice);
    assert.equal(coin.eventSource, spec.source);
  }
  const fwCoin = getCoinById('firework_coin');
  assert.ok(fwCoin);
  assert.equal(fwCoin.multiplier, 750);
  assert.equal(fwCoin.eventSource, 'wheel');
  assert.equal(fwCoin.fireworksPrice, undefined);

  // 3. Click cycle math: 250 clicks -> 500 FW, 500 -> 1000, 750 -> 1500
  assert.equal(CLICKS_PER_FIREWORKS_REWARD, 250);
  assert.equal(FIREWORKS_PER_CLICK_CYCLE, 500);
  for (const [clicks, expectedCycles, expectedFw] of [
    [0, 0, 0],
    [249, 0, 0],
    [250, 1, 500],
    [499, 1, 500],
    [500, 2, 1000],
    [750, 3, 1500],
  ]) {
    const cycles = Math.floor(clicks / CLICKS_PER_FIREWORKS_REWARD);
    assert.equal(cycles, expectedCycles);
    assert.equal(cycles * FIREWORKS_PER_CLICK_CYCLE, expectedFw);
  }

  // 4. Temporary boost math: server-timestamp, never multiplicative 8x/16x
  const baseNow = 1_800_000_000_000;
  const initProgress = createInitialEventProgress('test_uid', 'tester');
  assert.equal(getActiveTempBoostMultiplier(initProgress, baseNow), 1);
  assert.equal(getRemainingBoostMs(initProgress, baseNow), 0);

  // Activate 2x for 10 min
  const b1 = computeNextTempBoostState(initProgress, 2, TEMP_BOOST_DURATION_MS, baseNow);
  assert.equal(b1.activeBoostMultiplier, 2);
  assert.equal(b1.activeBoostExpiresAtMs, baseNow + TEMP_BOOST_DURATION_MS);
  assert.equal(getActiveTempBoostMultiplier(b1, baseNow + 1000), 2);
  assert.equal(getActiveTempBoostMultiplier(b1, baseNow + TEMP_BOOST_DURATION_MS), 1);

  // Same-tier 2x extends duration (not 4x!) and caps at 60 min
  const b2 = computeNextTempBoostState(b1, 2, TEMP_BOOST_DURATION_MS, baseNow + 1000);
  assert.equal(b2.activeBoostMultiplier, 2);
  assert.equal(b2.activeBoostExpiresAtMs, baseNow + 2 * TEMP_BOOST_DURATION_MS);
  let capped = b2;
  for (let i = 0; i < 10; i++) {
    capped = computeNextTempBoostState(capped, 2, TEMP_BOOST_DURATION_MS, baseNow + 1000);
  }
  assert.equal(capped.activeBoostMultiplier, 2);
  assert.ok(capped.activeBoostExpiresAtMs <= baseNow + 1000 + TEMP_BOOST_MAX_STACKED_MS);

  // Upgrade 2x -> 4x (never 8x!)
  const b4 = computeNextTempBoostState(b1, 4, TEMP_BOOST_DURATION_MS, baseNow + 5000);
  assert.equal(b4.activeBoostMultiplier, 4);
  assert.equal(b4.activeBoostExpiresAtMs, baseNow + 5000 + TEMP_BOOST_DURATION_MS);

  // Landing 2x while 4x is active keeps 4x unchanged (no downgrade, no 8x)
  const keep4 = computeNextTempBoostState(b4, 2, TEMP_BOOST_DURATION_MS, baseNow + 10000);
  assert.equal(keep4.activeBoostMultiplier, 4);
  assert.equal(keep4.activeBoostExpiresAtMs, b4.activeBoostExpiresAtMs);

  // Landing 4x while 4x is active stays 4x (never 16x!)
  const extend4 = computeNextTempBoostState(b4, 4, TEMP_BOOST_DURATION_MS, baseNow + 10000);
  assert.equal(extend4.activeBoostMultiplier, 4);
  assert.equal(extend4.activeBoostExpiresAtMs, b4.activeBoostExpiresAtMs + TEMP_BOOST_DURATION_MS);

  // 5. Event live/ended checks
  assert.equal(isNewYearEventLive({ enabled: true, deadlineMs: baseNow + 60_000 }, baseNow), true);
  assert.equal(isNewYearEventLive({ enabled: true, deadlineMs: baseNow - 1 }, baseNow), false);
  assert.equal(isNewYearEventLive({ enabled: false, deadlineMs: baseNow + 60_000 }, baseNow), false);

  // 6. Live API checks against localhost:3000
  const statusRes = await fetch('http://localhost:3000/api/event/status');
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as {
    ok: boolean;
    wheelCost: number;
    wheelTotalWeight: number;
    wheelRewards: Array<{ id: string; weight: number; probabilityPercent: number }>;
    clickCycleTarget: number;
    fireworksPerCycle: number;
  };
  assert.equal(statusJson.ok, true);
  assert.equal(statusJson.wheelCost, 1_000_000_000);
  assert.equal(statusJson.wheelTotalWeight, 1000);
  assert.equal(statusJson.wheelRewards.length, 7);
  assert.equal(statusJson.clickCycleTarget, 250);
  assert.equal(statusJson.fireworksPerCycle, 500);

  for (const [url, method, body] of [
    ['http://localhost:3000/api/event/clicks/record', 'POST', { count: 10, batchId: 'b_1' }],
    ['http://localhost:3000/api/event/wheel/spin', 'POST', { spinId: 's_1' }],
    ['http://localhost:3000/api/event/shop/buy', 'POST', { coinId: 'sparkler_coin', buyId: 'buy_1' }],
    ['http://localhost:3000/api/event/config', 'POST', { enabled: false }],
    ['http://localhost:3000/api/event/admin/stats', 'GET', undefined],
  ] as const) {
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(res.status, 401, `Expected 401 unauthenticated for ${method} ${url}, got ${res.status}`);
  }

  // 7. Live Firestore security rules checks for New Year Festival collections
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
    projectId: string;
    firestoreDatabaseId: string;
  };
  const firestoreBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents`;

  const ownerClaimResp = await fetch(`${firestoreBase}/usernames/junior_owner`);
  assert.equal(ownerClaimResp.status, 200);
  const ownerClaimJson = (await ownerClaimResp.json()) as {
    fields?: { ownerId?: { stringValue?: string } };
  };
  const liveOwnerUid = ownerClaimJson.fields?.ownerId?.stringValue;
  assert.ok(liveOwnerUid && liveOwnerUid.length > 10, 'Original owner UID preserved');

  // Unauthenticated reads/writes blocked on player event docs & transactions
  const unauthEventGet = await fetch(
    `${firestoreBase}/newYearEvent/${encodeURIComponent(liveOwnerUid)}`
  );
  assert.equal(unauthEventGet.status, 403, 'newYearEvent rejects unauthenticated reads');

  const unauthEventWrite = await fetch(
    `${firestoreBase}/newYearEvent/${encodeURIComponent(liveOwnerUid)}?updateMask.fieldPaths=fireworksBalance`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { fireworksBalance: { integerValue: '999999' } } }),
    }
  );
  assert.equal(unauthEventWrite.status, 403, 'newYearEvent rejects unauthenticated writes');

  const unauthTxList = await fetch(`${firestoreBase}/eventTransactions`);
  assert.equal(unauthTxList.status, 403, 'eventTransactions rejects unauthenticated list');

  const unauthConfigWrite = await fetch(
    `${firestoreBase}/eventConfig/newYear2027?updateMask.fieldPaths=enabled`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { enabled: { booleanValue: false } } }),
    }
  );
  assert.equal(unauthConfigWrite.status, 403, 'eventConfig rejects unauthenticated writes');

  console.log('All New Year Fireworks Festival unit, API, and Firestore rules tests passed.');
  process.exit(0);
}

run().catch((err) => {
  console.error('New Year event test failed:', err);
  process.exit(1);
});
