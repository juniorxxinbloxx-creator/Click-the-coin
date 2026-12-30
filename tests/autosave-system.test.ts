import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { deleteUser, signInWithEmailAndPassword, signOut, type User } from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';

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
  const {
    loadPlayerCloudSave,
    performRebirthOnServer,
    saveProgressToServer,
    syncPlayerAndLeaderboard,
  } = await import('../src/lib/cloudSync.ts');
  const {
    loadMyEventProgress,
    recordEventClicks,
  } = await import('../src/lib/eventService.ts');

  // ---------------------------------------------------------------------------
  // 1. Static Verification: 10s Autosave, Indicator Strings, Retry, Keepalive, Multi-Tab
  // ---------------------------------------------------------------------------
  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const topNavSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/TopNav.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/ProfileView.tsx'), 'utf8');

  assert.ok(appSrc.includes('10_000'), 'App.tsx must run autosave every 10_000 ms');
  assert.ok(!appSrc.includes('6_000'), 'Legacy 6_000 ms autosave interval must be removed');
  assert.ok(
    appSrc.includes('discreteVersionRef') && appSrc.includes('lastConfirmedDiscreteVersionRef'),
    'App.tsx must separate discrete actions from 200ms passive MPS ticks so Saving... settles cleanly to Saved'
  );
  assert.ok(
    appSrc.includes('rebirthInFlightRef.current') && appSrc.includes('noNewerDiscreteMutation'),
    'App.tsx must pause background MPS/autosave during rebirth and resolve Saved on noNewerDiscreteMutation'
  );
  assert.ok(appSrc.includes('scheduleRetrySync'), 'App.tsx must implement backoff retry on failure');
  assert.ok(appSrc.includes('pagehide'), 'App.tsx must flush progress on pagehide');
  assert.ok(appSrc.includes('BroadcastChannel'), 'App.tsx must coordinate across open tabs');
  const cloudSyncSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/cloudSync.ts'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert.ok(
    cloudSyncSrc.includes('fetchWithTimeout') && cloudSyncSrc.includes('AbortController'),
    'cloudSync.ts must wrap network calls with AbortController timeouts'
  );
  assert.ok(
    serverSrc.includes('timeoutMs = 10_000') && serverSrc.includes('AbortController'),
    'server.ts must bound Firestore REST requests with timeouts'
  );
  assert.ok(topNavSrc.includes("'Saving...'"), 'TopNav must show Saving...');
  assert.ok(topNavSrc.includes("'Saved'"), 'TopNav must show Saved');
  assert.ok(
    topNavSrc.includes("'Save failed — retrying...'"),
    'TopNav must show Save failed — retrying...'
  );
  assert.ok(profileSrc.includes('Saving...'), 'ProfileView must show Saving...');
  assert.ok(profileSrc.includes('Save failed — retrying...'), 'ProfileView must show Save failed — retrying...');

  // Unauthenticated /api/save-progress rejected
  const unauthSaveRes = await nativeFetch('http://127.0.0.1:3000/api/save-progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ saveTxId: 'unauth_1', ownerId: 'fake', next: {} }),
  });
  assert.equal(unauthSaveRes.status, 401, 'Unauthenticated /api/save-progress must return 401');

  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const email = `e2e_save_${suffix}@example.com`;
  const password = `SaveTest!${suffix}99`;
  const username = `e2e_sv_${suffix.slice(0, 8)}`;

  let testUser: User | null = null;
  let uid = '';
  const emailHash = await sha256EmailHex(email);

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    testUser = cred.user;
    uid = cred.user.uid;

    const created = await createRegisteredAccount({
      user: cred.user,
      username,
      password,
      confirmPassword: password,
      isServerVerifiedOwner: false,
    });
    let currentSave = created.saved;
    let baseline = { ...created.saved };

    // -------------------------------------------------------------------------
    // 2. Money, Clicks, Upgrades & Diff-Only Speed Benchmark
    // -------------------------------------------------------------------------
    const t0 = Date.now();
    const afterMoneyAndClicks = {
      ...currentSave,
      balance: 15_000,
      runEarnings: 15_000,
      lifetimeEarnings: 15_000,
      maxLifetimeEarnings: 15_000,
      totalClicks: 42,
      clickUpgradeLevels: { click_polish: 2 },
      mpsUpgradeLevels: { mps_jar: 3 },
      lastSavedAtMs: Date.now(),
    };

    const txMoney = `tx_money_${suffix}`;
    const saveRes1 = await saveProgressToServer({
      saveTxId: txMoney,
      next: afterMoneyAndClicks,
      base: baseline,
    });
    const saveDurationMs = Date.now() - t0;
    assert.equal(saveRes1.ok, true, `Initial fast save failed: ${saveRes1.reason}`);
    assert.ok(saveRes1.saved);
    assert.equal(saveRes1.saved.balance, 15_000);
    assert.equal(saveRes1.saved.totalClicks, 42);
    assert.equal(saveRes1.saved.clickUpgradeLevels.click_polish, 2);
    assert.equal(saveRes1.saved.mpsUpgradeLevels.mps_jar, 3);
    assert.ok(
      typeof saveRes1.moneyPerSecond === 'number' && saveRes1.moneyPerSecond > 0,
      'Server must compute authoritative moneyPerSecond after saving MPS upgrades'
    );
    assert.ok(saveDurationMs < 5000, `Fast diff save took too long: ${saveDurationMs}ms`);

    currentSave = saveRes1.saved;
    baseline = { ...saveRes1.saved };

    // -------------------------------------------------------------------------
    // 3. Duplicate Transaction Protection & No-Op Save Optimization
    // -------------------------------------------------------------------------
    const dupRes = await saveProgressToServer({
      saveTxId: txMoney,
      next: afterMoneyAndClicks,
      base: baseline,
    });
    assert.equal(dupRes.ok, true);
    assert.equal(dupRes.deduplicated, true, 'Retried saveTxId must deduplicate cleanly');

    const noopRes = await saveProgressToServer({
      saveTxId: `tx_noop_${suffix}`,
      next: currentSave,
      base: baseline,
    });
    assert.equal(noopRes.ok, true);
    assert.equal(noopRes.noop, true, 'Unchanged state must report noop: true with zero writes');

    // -------------------------------------------------------------------------
    // 4. Owned & Equipped Coins + Protected Coins Integrity
    // -------------------------------------------------------------------------
    const withForgedAndRegularCoin = {
      ...currentSave,
      balance: 14_750,
      ownedCoinIds: [...currentSave.ownedCoinIds, 'silver_crown', 'owner_coin'],
      equippedCoinId: 'silver_crown',
      lastSavedAtMs: Date.now(),
    };
    const coinRes = await saveProgressToServer({
      saveTxId: `tx_coin_${suffix}`,
      next: withForgedAndRegularCoin,
      base: baseline,
    });
    assert.equal(coinRes.ok, true, `Coin save failed: ${coinRes.reason}`);
    assert.ok(coinRes.saved);
    assert.ok(coinRes.saved.ownedCoinIds.includes('silver_crown'));
    assert.ok(
      !coinRes.saved.ownedCoinIds.includes('owner_coin'),
      'Forged protected coin must never be accepted via /api/save-progress'
    );
    assert.equal(coinRes.saved.equippedCoinId, 'silver_crown');
    currentSave = coinRes.saved;
    baseline = { ...coinRes.saved };

    // -------------------------------------------------------------------------
    // 5. Rebirth Persistence & Protection Against Stale Pre-Rebirth Save
    // -------------------------------------------------------------------------
    const preRebirthStaleSnapshot = {
      ...currentSave,
      balance: 12_500,
      runEarnings: 12_500,
      lastSavedAtMs: Date.now(),
    };
    const rebRes = await performRebirthOnServer(0);
    assert.equal(rebRes.ok, true, `Rebirth failed: ${rebRes.reason}`);
    assert.equal(rebRes.rebirthCount, 1);
    assert.equal(rebRes.rebirthMultiplier, 2);

    const staleAfterRebirthRes = await saveProgressToServer({
      saveTxId: `tx_stale_reb_${suffix}`,
      next: preRebirthStaleSnapshot,
      base: baseline,
    });
    assert.equal(staleAfterRebirthRes.ok, true);
    assert.equal(
      staleAfterRebirthRes.mergedFromServer,
      true,
      'Pre-rebirth snapshot must merge from post-rebirth server state instead of overwriting rebirth!'
    );
    assert.equal(staleAfterRebirthRes.saved?.rebirthCount, 1);
    assert.equal(staleAfterRebirthRes.saved?.balance, 0);
    currentSave = staleAfterRebirthRes.saved!;
    baseline = { ...staleAfterRebirthRes.saved! };

    // -------------------------------------------------------------------------
    // 6. Fireworks Clicks & Event Progress Persistence
    // -------------------------------------------------------------------------
    const evClickRes = await recordEventClicks(100, `ev_${suffix}_1`);
    // If event is live, clicks increment; if event ended in config, server returns accepted: false cleanly
    if (evClickRes.ok && evClickRes.accepted) {
      assert.ok((evClickRes.eventProgress?.validatedEventClicks || 0) >= 100);
    }

    // Also test diff-only fallback client syncPlayerAndLeaderboard still works cleanly
    const afterClaim = {
      ...currentSave,
      balance: 500,
      runEarnings: 500,
      lifetimeEarnings: currentSave.lifetimeEarnings + 500,
      maxLifetimeEarnings: Math.max(currentSave.maxLifetimeEarnings, currentSave.lifetimeEarnings + 500),
      claimedAchievementIds: ['clicks_10'],
      lastSavedAtMs: Date.now(),
    };
    const syncFallback = await syncPlayerAndLeaderboard({
      previous: baseline,
      next: afterClaim,
      isNewCloudDoc: false,
    });
    assert.equal(syncFallback.receipt.accepted, true);
    currentSave = { ...afterClaim, maxLifetimeEarnings: syncFallback.saved.maxLifetimeEarnings };
    baseline = { ...currentSave };

    // -------------------------------------------------------------------------
    // 7. Failed Save Rejection Does Not Corrupt Cloud Progress + Retry Succeeds
    // -------------------------------------------------------------------------
    const bogusRateSave = await saveProgressToServer({
      saveTxId: `tx_bad_${suffix}`,
      next: {
        ...currentSave,
        balance: 9e15,
        runEarnings: 9e15,
        lifetimeEarnings: 9e15,
        maxLifetimeEarnings: 9e15,
        lastSavedAtMs: Date.now(),
      },
      base: baseline,
    });
    assert.equal(bogusRateSave.ok, false, 'Implausible rate jump must be rejected by server');
    const afterRejectedLoad = await loadPlayerCloudSave(uid);
    assert.ok(afterRejectedLoad);
    assert.equal(afterRejectedLoad.balance, 500, 'Rejected save must not corrupt cloud balance');
    assert.equal(afterRejectedLoad.rebirthCount, 1);

    // Retry with valid progress succeeds cleanly
    const retryValidRes = await saveProgressToServer({
      saveTxId: `tx_retry_${suffix}`,
      next: {
        ...currentSave,
        balance: 620,
        runEarnings: 620,
        lifetimeEarnings: currentSave.lifetimeEarnings + 120,
        maxLifetimeEarnings: currentSave.maxLifetimeEarnings,
        totalClicks: currentSave.totalClicks + 5,
        lastSavedAtMs: Date.now(),
      },
      base: baseline,
    });
    assert.equal(retryValidRes.ok, true);
    assert.equal(retryValidRes.saved?.balance, 620);
    currentSave = retryValidRes.saved!;
    baseline = { ...retryValidRes.saved! };

    // -------------------------------------------------------------------------
    // 8. Concurrent Save Serialization (Two Overlapping Saves Do Not Corrupt)
    // -------------------------------------------------------------------------
    const [concA, concB] = await Promise.all([
      saveProgressToServer({
        saveTxId: `tx_concA_${suffix}`,
        next: {
          ...currentSave,
          balance: 700,
          runEarnings: 700,
          lifetimeEarnings: currentSave.lifetimeEarnings + 80,
          totalClicks: currentSave.totalClicks + 2,
          lastSavedAtMs: Date.now(),
        },
        base: baseline,
      }),
      saveProgressToServer({
        saveTxId: `tx_concB_${suffix}`,
        next: {
          ...currentSave,
          balance: 750,
          runEarnings: 750,
          lifetimeEarnings: currentSave.lifetimeEarnings + 130,
          totalClicks: currentSave.totalClicks + 4,
          lastSavedAtMs: Date.now(),
        },
        base: baseline,
      }),
    ]);
    const concResults = [concA, concB];
    assert.equal(
      concResults.filter((r) => r.ok).length,
      1,
      'Exactly one of two simultaneous in-flight saves succeeds while the other safely returns conflict'
    );
    assert.equal(
      concResults.find((r) => !r.ok)?.code,
      'conflict',
      'Concurrent overlapping save must return conflict code for safe retry'
    );
    currentSave = concResults.find((r) => r.ok)!.saved!;
    baseline = { ...currentSave };

    // -------------------------------------------------------------------------
    // 9. Multi-Tab Safety: Newer Tab A Purchase + Older Tab B Additive Merge
    // -------------------------------------------------------------------------
    const tabABase = { ...baseline };
    // Tab A advances and buys silver/gold or upgrade 2s later
    const token = await cred.user.getIdToken();
    assert.ok(token);
    // Simulate server timestamp ahead of Tab B's baseline by updating via Tab A with future timestamp
    const tabANext = {
      ...tabABase,
      balance: currentSave.balance - 100,
      mpsUpgradeLevels: { mps_jar: 1 },
      lastSavedAtMs: Date.now(),
    };
    const tabARes = await saveProgressToServer({
      saveTxId: `tx_tabA_${suffix}`,
      next: tabANext,
      base: tabABase,
    });
    assert.equal(tabARes.ok, true);
    const serverAfterTabA = tabARes.saved!;

    // Simulate Tab B holding an older baseline (> 1000ms older than server's lastSavedAtMs)
    const olderTabBBase = {
      ...tabABase,
      lastSavedAtMs: serverAfterTabA.lastSavedAtMs - 5000,
    };
    const tabBNext = {
      ...tabABase,
      balance: tabABase.balance + 250,
      runEarnings: tabABase.runEarnings + 250,
      lifetimeEarnings: tabABase.lifetimeEarnings + 250,
      totalClicks: tabABase.totalClicks + 15,
      lastSavedAtMs: Date.now(),
    };
    const tabBRes = await saveProgressToServer({
      saveTxId: `tx_tabB_${suffix}`,
      next: tabBNext,
      base: olderTabBBase,
    });
    assert.equal(tabBRes.ok, true, `Tab B merge save failed: ${tabBRes.reason}`);
    assert.equal(tabBRes.mergedFromServer, true, 'Older Tab B save must trigger safe merge');
    assert.equal(
      tabBRes.saved?.mpsUpgradeLevels.mps_jar,
      1,
      'Tab A upgrade must NEVER be overwritten by older Tab B'
    );
    assert.equal(
      tabBRes.saved?.balance,
      serverAfterTabA.balance + 250,
      'Tab B uncommitted additive earnings must be preserved cleanly'
    );
    assert.equal(
      tabBRes.saved?.totalClicks,
      serverAfterTabA.totalClicks + 15,
      'Tab B uncommitted clicks must be preserved cleanly'
    );

    // -------------------------------------------------------------------------
    // 10 & 11. Page Refresh & Sign-Out / Sign-In Restoration Verification
    // -------------------------------------------------------------------------
    const refreshedCloud = await loadPlayerCloudSave(uid);
    const refreshedEv = await loadMyEventProgress(uid, username);
    assert.ok(refreshedCloud);
    assert.equal(refreshedCloud.rebirthCount, 1);
    assert.equal(refreshedCloud.equippedCoinId, 'silver_crown');
    assert.equal(refreshedCloud.mpsUpgradeLevels.mps_jar, 1);
    assert.ok(refreshedCloud.claimedAchievementIds.includes('clicks_10'));
    assert.equal(refreshedEv.userId, uid);

    await signOut(auth);
    const reAuth = await signInWithEmailAndPassword(auth, email, password);
    testUser = reAuth.user;
    const restoredAfterSignIn = await loadPlayerCloudSave(reAuth.user.uid);
    assert.ok(restoredAfterSignIn);
    assert.equal(restoredAfterSignIn.balance, tabBRes.saved!.balance);
    assert.equal(restoredAfterSignIn.totalClicks, tabBRes.saved!.totalClicks);
    assert.equal(restoredAfterSignIn.rebirthCount, 1);
    assert.equal(restoredAfterSignIn.equippedCoinId, 'silver_crown');

    const lbSnap = await getDoc(doc(db, 'leaderboard', uid));
    assert.equal(lbSnap.exists(), true, 'Leaderboard doc must stay synced');
    assert.equal(lbSnap.data()!.rebirthCount, 1);
    assert.equal(lbSnap.data()!.equippedCoinId, 'silver_crown');

    // -------------------------------------------------------------------------
    // 12. High-MPS Passive Ticks During In-Flight Save & Sync Status Resolution
    // -------------------------------------------------------------------------
    // Reproduce the exact llxincoin condition: Rebirth 9/10, $50.46T balance,
    // high MPS (~$32.4B/s) firing 200ms ticks while a cloud save is in flight.
    // Step rebirthCount 2..9 monotonically (+1 per write) per Firestore rules.
    const stepBaseLifetime = Math.max(restoredAfterSignIn.lifetimeEarnings, 86_888_209_034_924.84);
    for (let reb = 2; reb <= 9; reb += 1) {
      const stepBalance = reb === 9 ? 50_460_000_000_000 : 10_000_000_000_000;
      const stepMps = reb === 9 ? 32_400_000_000 : 1_000_000;
      const stepBatch = writeBatch(db);
      stepBatch.set(
        doc(db, 'players', uid),
        {
          ownerId: uid,
          username,
          balance: stepBalance,
          runEarnings: stepBalance,
          lifetimeEarnings: stepBaseLifetime,
          maxLifetimeEarnings: stepBaseLifetime,
          rebirthCount: reb,
          ownedCoinIds: ['bronze_starter', 'silver_crown', 'firework_coin'],
          equippedCoinId: 'firework_coin',
          claimedAchievementIds: ['clicks_10'],
          mpsUpgradeLevels: { mps_reserve: 135 },
          moneyPerSecond: stepMps,
          lastSavedAtMs: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      stepBatch.set(
        doc(db, 'leaderboard', uid),
        {
          userId: uid,
          username,
          lifetimeEarnings: stepBaseLifetime,
          maxLifetimeEarnings: stepBaseLifetime,
          moneyPerSecond: stepMps,
          rebirthCount: reb,
          equippedCoinId: 'firework_coin',
          coinsOwned: 3,
          isVerifiedOwner: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await stepBatch.commit();
    }

    const highMpsBase = (await loadPlayerCloudSave(uid))!;
    assert.equal(highMpsBase.rebirthCount, 9);
    assert.equal(highMpsBase.balance, 50_460_000_000_000);

    // Simulate our App.tsx version state machine under 200ms passive MPS ticks
    let saveVersion = 100;
    let discreteVersion = 10;
    let lastConfirmedDiscreteVersion = 9;
    let syncStatus: 'saving' | 'saved' | 'error' = 'saved';
    let isDirty = true;

    const simulateFlushWithPassiveTicks = async (
      saveFn: () => Promise<{ ok: boolean; reason?: string; error?: string; code?: string }>
    ): Promise<{ ok: boolean; error?: string; code?: string }> => {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const startVer = saveVersion;
        const startDiscreteVer = discreteVersion;
        syncStatus = 'saving';
        // Simulate passive 200ms MPS tick arriving mid-flight (saveVersion++ only)
        saveVersion += 1;
        const res = await saveFn();
        if (!res.ok) {
          syncStatus = 'error';
          isDirty = true;
          const errText = res.reason || res.error || 'Save failed — retrying...';
          if (attempt === 2) return { ok: false, error: errText, code: res.code };
          continue;
        }
        lastConfirmedDiscreteVersion = Math.max(lastConfirmedDiscreteVersion, startDiscreteVer);
        const noNewerLocal = saveVersion === startVer;
        const noNewerDiscrete = discreteVersion === startDiscreteVer;
        isDirty = !noNewerLocal;
        syncStatus = noNewerDiscrete ? 'saved' : 'saving';
        if (!isDirty || discreteVersion <= lastConfirmedDiscreteVersion) {
          return { ok: true };
        }
      }
      return { ok: false, error: 'Could not finish saving.' };
    };

    const passiveSaveTick = {
      ...highMpsBase,
      balance: highMpsBase.balance + 6_296_400_000,
      runEarnings: highMpsBase.runEarnings + 6_296_400_000,
      lifetimeEarnings: highMpsBase.lifetimeEarnings + 6_296_400_000,
      maxLifetimeEarnings: highMpsBase.maxLifetimeEarnings + 6_296_400_000,
      lastSavedAtMs: Date.now(),
    };
    const passiveFlushRes = await simulateFlushWithPassiveTicks(() =>
      saveProgressToServer({
        saveTxId: `tx_highmps_${suffix}`,
        next: passiveSaveTick,
        base: highMpsBase,
      })
    );
    assert.equal(passiveFlushRes.ok, true, `Flush must succeed despite passive MPS ticks: ${passiveFlushRes.error}`);
    assert.equal(syncStatus, 'saved', 'UI status must transition cleanly to Saved (not stay stuck on Saving...)');
    assert.equal(isDirty, true, 'Future passive MPS ticks remain queued for the next 10s autosave');

    // -------------------------------------------------------------------------
    // 13. Network Timeout / Save Failure Must Not Hang & Must Block Rebirth Safely
    // -------------------------------------------------------------------------
    const prevFetch = globalThis.fetch;
    let simulatedSaveFailures = 0;
    try {
      globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        if (typeof input === 'string' && input.includes('/api/save-progress')) {
          simulatedSaveFailures += 1;
          const abortErr = new Error('The operation was aborted due to timeout');
          abortErr.name = 'AbortError';
          return Promise.reject(abortErr);
        }
        return prevFetch(input, init);
      };

      const failedFlush = await simulateFlushWithPassiveTicks(() =>
        saveProgressToServer({
          saveTxId: `tx_timeout_${suffix}`,
          next: passiveSaveTick,
          base: highMpsBase,
        })
      );
      assert.equal(failedFlush.ok, false, 'Timed-out saves must reject cleanly instead of hanging');
      assert.equal(failedFlush.code, 'timeout', 'AbortError must map to explicit timeout code');
      assert.equal(simulatedSaveFailures, 3, 'Flush retries 3 times cleanly before failing safely');
      assert.equal(syncStatus, 'error', 'Failed flush must report Save failed state, not Saving...');
      assert.ok(
        failedFlush.error && failedFlush.error.toLowerCase().includes('timed out'),
        `Timeout error should be user-readable, got: ${failedFlush.error}`
      );
    } finally {
      globalThis.fetch = prevFetch;
    }

    // Verify account was NOT rebirthed and retained Rebirth 9 + $50.46T+ on server
    const beforeRecovery = await loadPlayerCloudSave(uid);
    assert.ok(beforeRecovery);
    assert.equal(beforeRecovery.rebirthCount, 9, 'Rebirth must NOT execute when flush fails');
    assert.ok(beforeRecovery.balance >= 50_460_000_000_000, 'Balance must remain intact after failed save');

    // -------------------------------------------------------------------------
    // 14. Recovery After Reconnect -> Flush -> Atomic Rebirth 9 -> 10 (x11)
    // -------------------------------------------------------------------------
    const recoveryFlush = await simulateFlushWithPassiveTicks(() =>
      saveProgressToServer({
        saveTxId: `tx_recover_${suffix}`,
        next: {
          ...beforeRecovery,
          balance: beforeRecovery.balance + 1_000_000_000,
          runEarnings: beforeRecovery.runEarnings + 1_000_000_000,
          lifetimeEarnings: beforeRecovery.lifetimeEarnings + 1_000_000_000,
          maxLifetimeEarnings: beforeRecovery.maxLifetimeEarnings + 1_000_000_000,
          lastSavedAtMs: Date.now(),
        },
        base: beforeRecovery,
      })
    );
    assert.equal(recoveryFlush.ok, true, `Recovery save after reconnect failed: ${recoveryFlush.error}`);
    assert.equal(syncStatus, 'saved');

    // Now perform Rebirth 9 -> 10 (requires $10T, player has ~$50.46T, grants x11 Everything)
    const rebirth10Res = await performRebirthOnServer(9);
    assert.equal(rebirth10Res.ok, true, `Rebirth 9 -> 10 failed: ${rebirth10Res.reason}`);
    assert.equal(rebirth10Res.rebirthCount, 10);
    assert.equal(rebirth10Res.rebirthMultiplier, 11);
    assert.equal(rebirth10Res.isMaxRebirth, true);
    assert.equal(rebirth10Res.balance, 0);

    const postRebirth10 = await loadPlayerCloudSave(uid);
    assert.ok(postRebirth10);
    assert.equal(postRebirth10.rebirthCount, 10);
    assert.equal(postRebirth10.balance, 0);
    assert.ok(postRebirth10.ownedCoinIds.includes('firework_coin'), 'Owned coins preserved on Rebirth 10');
    assert.equal(postRebirth10.equippedCoinId, 'firework_coin', 'Equipped Firework Coin preserved on Rebirth 10');
    assert.ok(postRebirth10.claimedAchievementIds.includes('clicks_10'), 'Claimed achievements preserved on Rebirth 10');

    console.log(
      `PASS autosave-system: all 14 scenarios verified (fast save ${saveDurationMs}ms, diff-only, passive MPS vs discrete status, timeout recovery, Rebirth 9->10 x11 protection, multi-tab merge, auth persistence).`
    );
  } finally {
    const cleanupErrors: string[] = [];
    const deleteTasks: Array<Promise<unknown>> = [];
    if (uid && auth.currentUser?.uid === uid) {
      deleteTasks.push(deleteDoc(doc(db, 'players', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'leaderboard', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'users', uid)));
      deleteTasks.push(deleteDoc(doc(db, 'usernames', username.toLowerCase())));
      if (emailHash) {
        deleteTasks.push(deleteDoc(doc(db, 'emailIndex', emailHash)));
      }
    }
    const settled = await Promise.allSettled(deleteTasks);
    for (const s of settled) {
      if (s.status === 'rejected') {
        cleanupErrors.push(String(s.reason));
      }
    }
    if (testUser && auth.currentUser?.uid === testUser.uid) {
      await deleteUser(testUser).catch((err) => cleanupErrors.push(String(err)));
    }
    await signOut(auth).catch(() => {});
    if (cleanupErrors.length > 0) {
      console.warn('Cleanup warnings:', cleanupErrors);
    }
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('autosave-system test failed:', err);
    process.exit(1);
  });
