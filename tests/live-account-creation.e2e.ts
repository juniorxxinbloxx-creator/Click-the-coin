import assert from 'node:assert/strict';
import {
  deleteUser,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';

// Route relative /api/* requests in Node to the live Express server on port 3000
const nativeFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === 'string' && input.startsWith('/')) {
    return nativeFetch(`http://127.0.0.1:3000${input}`, init);
  }
  return nativeFetch(input, init);
};

async function assertFailsPermission(promise: Promise<unknown>, label: string): Promise<void> {
  let rejected = false;
  try {
    await promise;
  } catch (err) {
    rejected = true;
    const msg = err instanceof Error ? err.message : String(err);
    assert.match(msg, /permission|insufficient/i, `${label} failed unexpectedly: ${msg}`);
  }
  assert.equal(rejected, true, `Expected permission denial for: ${label}`);
}

async function run() {
  const {
    auth,
    createUserWithEmailAndPassword,
    db,
    getFriendlyErrorMessage,
  } = await import('../src/lib/firebase.ts');
  const {
    createRegisteredAccount,
    getTokenVerifiedStatus,
    identifyAuthenticatedAccount,
    sha256EmailHex,
  } = await import('../src/lib/authService.ts');
  const {
    checkLeaderboardOutOfSync,
    fetchGlobalLeaderboard,
    isGenuineRegisteredLeaderboardEntry,
    loadPlayerCloudSave,
    syncPlayerAndLeaderboard,
  } = await import('../src/lib/cloudSync.ts');
  const { getEffectiveMps } = await import('../src/game/economy.ts');
  const { resolveAuthRouteState } = await import('../src/lib/authGate.ts');
  const { validateRegistrationOnServer } = await import('../src/lib/adminService.ts');

  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const emailA = `e2e.player.a.${suffix}@example.com`;
  const passwordA = 'llx_gamer';
  const usernameA = `e2e_a_${suffix}`.slice(0, 20);

  const emailB = `e2e.player.b.${suffix}@example.com`;
  const passwordB = 'second_player_99';
  const usernameB = `e2e_b_${suffix}`.slice(0, 20);

  let userA: User | null = null;
  let userB: User | null = null;
  let uidA = '';
  let uidB = '';
  let emailHashA = '';
  let emailHashB = '';
  let accountBCreated = false;

  try {
    // Scenario 1: First-time visitor -> Create Account page (no guest access)
    const firstVisitorGate = resolveAuthRouteState('/', false);
    assert.equal(firstVisitorGate.mode, 'signup');
    assert.equal(firstVisitorGate.redirectPath, '/signup');

    // Scenario 5: Unauthenticated visitor attempts /admin -> Login page + server rejects 401
    const unauthAdminRoute = resolveAuthRouteState('/admin', false);
    assert.equal(unauthAdminRoute.mode, 'login');
    assert.equal(unauthAdminRoute.redirectPath, '/login');
    assert.equal(unauthAdminRoute.requestedAdmin, true);

    const unauthAdminVerifyRes = await nativeFetch('http://127.0.0.1:3000/api/admin/verify');
    assert.equal(unauthAdminVerifyRes.status, 401, 'Server rejects unauthenticated /api/admin/verify');

    // Scenario 6 (unauthenticated): Guest & unauthenticated backend progress/DB writes are impossible
    const unauthProgressRes = await nativeFetch('http://127.0.0.1:3000/api/validate-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ save: { ownerId: 'guest', balance: 100 } }),
    });
    assert.equal(unauthProgressRes.status, 401, 'Server rejects unauthenticated /api/validate-progress');

    await assertFailsPermission(
      setDoc(doc(db, 'players', `guest_${suffix}`), {
        ownerId: `guest_${suffix}`,
        username: 'GuestPlayer',
        balance: 0,
        lifetimeEarnings: 0,
        maxLifetimeEarnings: 0,
        moneyPerSecond: 0,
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
        lastSavedAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      'Unauthenticated guest player creation'
    );

    // Confirm owner claim stays intact before & after
    const ownerClaimBefore = await getDoc(doc(db, 'usernames', 'junior_owner'));
    assert.equal(ownerClaimBefore.exists(), true, 'junior_owner username claim must exist');
    const originalOwnerUid = String(ownerClaimBefore.data()?.ownerId || '');
    assert.ok(originalOwnerUid.length > 10, 'Original owner UID present');

    // Public Global Leaderboard loads cleanly while logged out (read-only), and rejects visitor writes
    await signOut(auth).catch(() => {});
    const loggedOutLeaderboard = await fetchGlobalLeaderboard();
    assert.ok(loggedOutLeaderboard.topEntries.length >= 2, 'Public leaderboard loads while logged out');
    assert.equal(loggedOutLeaderboard.playerRank, null);
    assert.equal(loggedOutLeaderboard.playerEntry, null);
    assert.equal(
      loggedOutLeaderboard.topEntries.every((entry) => isGenuineRegisteredLeaderboardEntry(entry)),
      true,
      'Logged-out leaderboard shows only genuine registered players'
    );

    await assertFailsPermission(
      setDoc(doc(db, 'leaderboard', `visitor_${suffix}`), {
        userId: `visitor_${suffix}`,
        username: 'VisitorTest',
        lifetimeEarnings: 500,
        maxLifetimeEarnings: 500,
        moneyPerSecond: 0,
        rebirthCount: 0,
        equippedCoinId: 'bronze_starter',
        coinsOwned: 1,
        isVerifiedOwner: false,
        updatedAt: serverTimestamp(),
      }),
      'Unauthenticated visitor creating leaderboard entry'
    );
    await assertFailsPermission(
      deleteDoc(doc(db, 'leaderboard', originalOwnerUid)),
      'Unauthenticated visitor deleting leaderboard entry'
    );

    // Scenario 4: New Firebase email -> Create Account page (never auto-creates account)
    const credA = await createUserWithEmailAndPassword(auth, emailA, passwordA);
    userA = credA.user;
    uidA = userA.uid;
    assert.ok(uidA.length > 10);
    assert.equal(userA.isAnonymous, false);
    assert.equal(userA.emailVerified, false, 'Newly created password user starts unverified');
    assert.equal(
      await getTokenVerifiedStatus(userA),
      false,
      'Token verified status must honestly report false when unverified'
    );

    // Server validation: blocks guest/reserved usernames, allows valid non-owner username
    for (const blockedName of ['junior_owner', 'guest', 'GuestPlayer', 'anonymous', 'CoinPlayer']) {
      const blockedRes = await validateRegistrationOnServer(blockedName);
      assert.equal(blockedRes.ok, false, `Server blocks reserved/guest username: ${blockedName}`);
    }

    const okReg = await validateRegistrationOnServer(usernameA);
    assert.equal(okReg.ok, true, 'Server allows valid non-owner registration');
    assert.equal(okReg.isOwner, false, 'Server never grants owner to regular email');

    const preIdent = await identifyAuthenticatedAccount({
      uid: uidA,
      email: userA.email,
      emailVerified: false,
      isServerVerifiedOwner: false,
    });
    assert.equal(preIdent.status, 'needs_signup');

    // Firestore rules reject creating player/leaderboard with guest username even while authenticated
    await assertFailsPermission(
      setDoc(doc(db, 'players', uidA), {
        ownerId: uidA,
        username: 'GuestPlayer',
        balance: 0,
        lifetimeEarnings: 0,
        maxLifetimeEarnings: 0,
        moneyPerSecond: 0,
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
        lastSavedAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
      'Authenticated player using GuestPlayer username'
    );

    // Complete real registration (writes usernames, players, leaderboard, accounts, emailRegistry)
    const created = await createRegisteredAccount({
      user: userA,
      username: usernameA,
      password: passwordA,
      confirmPassword: passwordA,
      isServerVerifiedOwner: false,
    });
    assert.equal(created.saved.ownerId, uidA);
    assert.equal(created.saved.username, usernameA);
    assert.equal(created.saved.isVerifiedOwner, false);
    assert.equal(created.account.emailVerified, false);

    // Verify all matching Firestore documents exist with exact UID & unverified/non-owner state
    emailHashA = await sha256EmailHex(emailA);
    const [playerSnap, accountSnap, lbSnap, unameSnap, regSnap] = await Promise.all([
      getDoc(doc(db, 'players', uidA)),
      getDoc(doc(db, 'accounts', uidA)),
      getDoc(doc(db, 'leaderboard', uidA)),
      getDoc(doc(db, 'usernames', usernameA.toLowerCase())),
      getDoc(doc(db, 'emailRegistry', emailHashA)),
    ]);

    assert.equal(playerSnap.exists(), true, 'players/{uid} created in Firestore');
    assert.equal(accountSnap.exists(), true, 'accounts/{uid} created in Firestore');
    assert.equal(lbSnap.exists(), true, 'leaderboard/{uid} created in Firestore');
    assert.equal(unameSnap.exists(), true, 'usernames/{username} created in Firestore');
    assert.equal(regSnap.exists(), true, 'emailRegistry/{emailHash} created in Firestore');

    assert.equal(playerSnap.data()?.maxLifetimeEarnings, 0, 'players/{uid} initializes maxLifetimeEarnings');
    assert.equal(playerSnap.data()?.moneyPerSecond, 0, 'players/{uid} initializes moneyPerSecond');
    assert.equal(lbSnap.data()?.maxLifetimeEarnings, 0, 'leaderboard/{uid} initializes maxLifetimeEarnings');
    assert.equal(lbSnap.data()?.moneyPerSecond, 0, 'leaderboard/{uid} initializes moneyPerSecond');

    // Bug 1 & 2 (Account A): earn money, buy upgrades, buy/equip coin, spend balance without dropping maxLifetimeEarnings
    const earnedSaveA = {
      ...created.saved,
      balance: 50,
      runEarnings: 50,
      lifetimeEarnings: 50,
      maxLifetimeEarnings: 50,
      totalClicks: 25,
      clickUpgradeLevels: { click_polish: 1 },
      mpsUpgradeLevels: { mps_piggy: 2 },
      ownedCoinIds: ['bronze_starter', 'bronze_crest'],
      equippedCoinId: 'bronze_crest',
      lastSavedAtMs: Date.now(),
    };
    const spentSaveA = {
      ...earnedSaveA,
      balance: 24.98, // spent $25.02 on upgrades & bronze_crest; maxLifetimeEarnings must stay $50
    };
    const expectedMpsA = getEffectiveMps(spentSaveA, 1); // (2 * 0.5) * 1.5 = 1.5
    assert.equal(expectedMpsA, 1.5, 'Expected MPS for Account A equals 1.5/s');

    const syncResA = await syncPlayerAndLeaderboard({
      previous: created.saved,
      next: spentSaveA,
      isNewCloudDoc: false,
      isServerVerifiedOwner: false,
      eventMultiplier: 1,
    });
    assert.equal(syncResA.saved.balance, 24.98);
    assert.equal(syncResA.saved.lifetimeEarnings, 50);
    assert.equal(syncResA.saved.maxLifetimeEarnings, 50);

    // Verify authoritative Firestore docs match between players/{uidA} and leaderboard/{uidA}
    const [playerAAfter, lbAAfter] = await Promise.all([
      getDoc(doc(db, 'players', uidA)),
      getDoc(doc(db, 'leaderboard', uidA)),
    ]);
    assert.equal(playerAAfter.data()?.balance, 24.98);
    assert.equal(playerAAfter.data()?.lifetimeEarnings, 50);
    assert.equal(playerAAfter.data()?.maxLifetimeEarnings, 50);
    assert.equal(playerAAfter.data()?.moneyPerSecond, expectedMpsA);
    assert.equal(playerAAfter.data()?.equippedCoinId, 'bronze_crest');
    assert.equal(playerAAfter.data()?.mpsUpgradeLevels?.mps_piggy, 2);
    assert.equal(lbAAfter.data()?.lifetimeEarnings, 50);
    assert.equal(lbAAfter.data()?.maxLifetimeEarnings, 50);
    assert.equal(lbAAfter.data()?.moneyPerSecond, expectedMpsA);
    assert.equal(lbAAfter.data()?.equippedCoinId, 'bronze_crest');
    assert.equal(lbAAfter.data()?.coinsOwned, 2);

    // Test all three global leaderboard categories (hygiene, sorting, owner badge, no fabricated MPS)
    const [lbNetWorth, lbMps, lbRebirths] = await Promise.all([
      fetchGlobalLeaderboard(uidA, 'maxLifetimeEarnings'),
      fetchGlobalLeaderboard(uidA, 'moneyPerSecond'),
      fetchGlobalLeaderboard(uidA, 'rebirthCount'),
    ]);
    for (const lbRes of [lbNetWorth, lbMps, lbRebirths]) {
      assert.ok(lbRes.topEntries.length >= 2, 'Live registered players present on leaderboard');
      assert.equal(
        lbRes.topEntries.every((entry) => isGenuineRegisteredLeaderboardEntry(entry)),
        true,
        'Every leaderboard row is a genuine registered account'
      );
    }
    for (let i = 1; i < lbNetWorth.topEntries.length; i += 1) {
      const prevVal = Math.max(lbNetWorth.topEntries[i - 1].maxLifetimeEarnings, lbNetWorth.topEntries[i - 1].lifetimeEarnings);
      const currVal = Math.max(lbNetWorth.topEntries[i].maxLifetimeEarnings, lbNetWorth.topEntries[i].lifetimeEarnings);
      assert.ok(prevVal >= currVal, 'Most Money leaderboard sorted descending');
    }
    for (let i = 1; i < lbMps.topEntries.length; i += 1) {
      assert.ok(
        lbMps.topEntries[i - 1].moneyPerSecond >= lbMps.topEntries[i].moneyPerSecond,
        'Money Per Second leaderboard sorted descending'
      );
    }
    for (let i = 1; i < lbRebirths.topEntries.length; i += 1) {
      assert.ok(
        lbRebirths.topEntries[i - 1].rebirthCount >= lbRebirths.topEntries[i].rebirthCount,
        'Rebirths leaderboard sorted descending'
      );
    }
    const ownerLbEntry = lbNetWorth.topEntries.find((e) => e.username === 'junior_owner');
    assert.ok(ownerLbEntry, 'Verified owner junior_owner appears on leaderboard');
    assert.equal(ownerLbEntry?.isVerifiedOwner, true, 'Owner verified badge preserved');

    const llxinRawSnap = await getDoc(doc(db, 'leaderboard', 'ABJx7C328cbXd8hxQ5lQlGg4eir2')).catch(() => null);
    if (llxinRawSnap && llxinRawSnap.exists() && llxinRawSnap.data()?.moneyPerSecond === undefined) {
      const llxinMpsRow = lbMps.topEntries.find((e) => e.username === 'llxincoin');
      assert.equal(llxinMpsRow?.moneyPerSecond, 0, 'Must never fabricate MPS when missing from DB');
    }

    // Bug 1 (Account A): Sign out -> Sign back in -> Confirm EXACT progress restored & leaderboard in sync
    await signOut(auth);
    const newDeviceLoginGate = resolveAuthRouteState('/login', false);
    assert.equal(newDeviceLoginGate.mode, 'login');
    const reloginA = await signInWithEmailAndPassword(auth, emailA, passwordA);
    userA = reloginA.user;
    assert.equal(userA.uid, uidA);

    const postIdentA = await identifyAuthenticatedAccount({
      uid: userA.uid,
      email: userA.email,
      emailVerified: await getTokenVerifiedStatus(userA),
      isServerVerifiedOwner: false,
    });
    assert.equal(postIdentA.status, 'existing_account');
    if (postIdentA.status === 'existing_account') {
      assert.equal(postIdentA.save.ownerId, uidA);
      assert.equal(postIdentA.save.username, usernameA);
      assert.equal(postIdentA.save.balance, 24.98);
      assert.equal(postIdentA.save.lifetimeEarnings, 50);
      assert.equal(postIdentA.save.maxLifetimeEarnings, 50);
      assert.equal(postIdentA.save.totalClicks, 25);
      assert.equal(postIdentA.save.clickUpgradeLevels.click_polish, 1);
      assert.equal(postIdentA.save.mpsUpgradeLevels.mps_piggy, 2);
      assert.equal(postIdentA.save.equippedCoinId, 'bronze_crest');
      assert.deepEqual(postIdentA.save.ownedCoinIds, ['bronze_starter', 'bronze_crest']);
      assert.equal(getEffectiveMps(postIdentA.save, 1), expectedMpsA);
      assert.equal(postIdentA.save.isVerifiedOwner, false);
      assert.equal(await checkLeaderboardOutOfSync(postIdentA.save, 1), false, 'Account A leaderboard stays in sync after relogin');
    }

    // Cross-account isolation & full Bug 1 + Bug 2 verification for second registered Account B
    await signOut(auth);
    const credB = await createUserWithEmailAndPassword(auth, emailB, passwordB);
    userB = credB.user;
    uidB = userB.uid;
    assert.notEqual(uidB, uidA);

    const nonOwnerAdminRes = await nativeFetch('http://127.0.0.1:3000/api/admin/verify', {
      headers: { Authorization: `Bearer ${await userB.getIdToken()}` },
    });
    assert.equal(nonOwnerAdminRes.status, 403, 'Non-owner player rejected from admin verify');

    await assertFailsPermission(
      getDoc(doc(db, 'players', uidA)),
      'User B reading User A player doc'
    );
    await assertFailsPermission(
      getDoc(doc(db, 'accounts', uidA)),
      'User B reading User A private account doc'
    );
    await assertFailsPermission(
      setDoc(doc(db, 'usernames', 'junior_owner'), {
        ownerId: uidB,
        username: 'junior_owner',
        createdAt: serverTimestamp(),
      }),
      'User B claiming junior_owner username'
    );

    const friendlyFromJson = getFriendlyErrorMessage(
      new Error('{"error":"Missing or insufficient permissions.","operationType":"create","path":"players/123"}')
    );
    assert.equal(friendlyFromJson.includes('{'), false);
    assert.equal(friendlyFromJson.includes('Missing or insufficient permissions'), false);

    const loadedAFromB = await loadPlayerCloudSave(uidA).catch(() => null);
    assert.equal(loadedAFromB, null, 'User B cannot load User A save');

    // Register Account B, earn different progress, save, sign out, sign back in, verify restoration & exact leaderboard parity
    const createdB = await createRegisteredAccount({
      user: userB,
      username: usernameB,
      password: passwordB,
      confirmPassword: passwordB,
      isServerVerifiedOwner: false,
    });
    accountBCreated = true;
    emailHashB = await sha256EmailHex(emailB);

    const progressB = {
      ...createdB.saved,
      balance: 60,
      runEarnings: 80,
      lifetimeEarnings: 80,
      maxLifetimeEarnings: 80,
      totalClicks: 40,
      mpsUpgradeLevels: { mps_piggy: 4 },
      lastSavedAtMs: Date.now(),
    };
    const expectedMpsB = getEffectiveMps(progressB, 1); // 4 * 0.5 * 1 = 2.0
    assert.equal(expectedMpsB, 2, 'Expected MPS for Account B equals 2.0/s');

    const syncResB = await syncPlayerAndLeaderboard({
      previous: createdB.saved,
      next: progressB,
      isNewCloudDoc: false,
      isServerVerifiedOwner: false,
      eventMultiplier: 1,
    });
    assert.equal(syncResB.saved.maxLifetimeEarnings, 80);

    const [playerBAfter, lbBAfter] = await Promise.all([
      getDoc(doc(db, 'players', uidB)),
      getDoc(doc(db, 'leaderboard', uidB)),
    ]);
    assert.equal(playerBAfter.data()?.balance, 60);
    assert.equal(playerBAfter.data()?.maxLifetimeEarnings, 80);
    assert.equal(playerBAfter.data()?.moneyPerSecond, expectedMpsB);
    assert.equal(lbBAfter.data()?.maxLifetimeEarnings, 80);
    assert.equal(lbBAfter.data()?.moneyPerSecond, expectedMpsB);
    assert.equal(lbBAfter.data()?.rebirthCount, 0);
    assert.ok(
      Number(lbBAfter.data()?.maxLifetimeEarnings) > Number(lbAAfter.data()?.maxLifetimeEarnings),
      'Account B maxLifetimeEarnings outranks Account A'
    );
    assert.ok(
      Number(lbBAfter.data()?.moneyPerSecond) > Number(lbAAfter.data()?.moneyPerSecond),
      'Account B moneyPerSecond outranks Account A'
    );

    await signOut(auth);
    const reloginB = await signInWithEmailAndPassword(auth, emailB, passwordB);
    userB = reloginB.user;
    const postIdentB = await identifyAuthenticatedAccount({
      uid: userB.uid,
      email: userB.email,
      emailVerified: await getTokenVerifiedStatus(userB),
      isServerVerifiedOwner: false,
    });
    assert.equal(postIdentB.status, 'existing_account');
    if (postIdentB.status === 'existing_account') {
      assert.equal(postIdentB.save.balance, 60);
      assert.equal(postIdentB.save.lifetimeEarnings, 80);
      assert.equal(postIdentB.save.maxLifetimeEarnings, 80);
      assert.equal(postIdentB.save.totalClicks, 40);
      assert.equal(postIdentB.save.mpsUpgradeLevels.mps_piggy, 4);
      assert.equal(getEffectiveMps(postIdentB.save, 1), expectedMpsB);
      assert.equal(await checkLeaderboardOutOfSync(postIdentB.save, 1), false, 'Account B leaderboard stays in sync after relogin');
    }

    // Confirm owner claim unchanged at end
    const ownerClaimAfter = await getDoc(doc(db, 'usernames', 'junior_owner'));
    assert.equal(ownerClaimAfter.data()?.ownerId, originalOwnerUid);

    console.log(
      `Live E2E passed: verified Account A & Account B save/logout/relogin restoration, spending preserves maxLifetimeEarnings, all 3 leaderboards sorted & exact (${lbNetWorth.topEntries.length} genuine rows), no fabricated MPS, and cross-account isolation.`
    );
  } finally {
    // Cleanup disposable Auth users AND all disposable Firestore e2e_* documents cleanly
    if (uidB) {
      try {
        await signInWithEmailAndPassword(auth, emailB, passwordB);
        if (auth.currentUser) {
          if (accountBCreated) {
            await Promise.all([
              deleteDoc(doc(db, 'leaderboard', uidB)).catch(() => {}),
              deleteDoc(doc(db, 'players', uidB)).catch(() => {}),
              deleteDoc(doc(db, 'accounts', uidB)).catch(() => {}),
              deleteDoc(doc(db, 'usernames', usernameB.toLowerCase())).catch(() => {}),
              ...(emailHashB
                ? [deleteDoc(doc(db, 'emailRegistry', emailHashB)).catch(() => {})]
                : []),
            ]);
          }
          await deleteUser(auth.currentUser).catch(() => {});
        }
      } catch {
        if (userB) {
          await deleteUser(userB).catch(() => {});
        }
      }
    }
    if (uidA) {
      try {
        await signInWithEmailAndPassword(auth, emailA, passwordA);
        if (auth.currentUser) {
          await Promise.all([
            deleteDoc(doc(db, 'leaderboard', uidA)).catch(() => {}),
            deleteDoc(doc(db, 'players', uidA)).catch(() => {}),
            deleteDoc(doc(db, 'accounts', uidA)).catch(() => {}),
            deleteDoc(doc(db, 'usernames', usernameA.toLowerCase())).catch(() => {}),
            ...(emailHashA
              ? [deleteDoc(doc(db, 'emailRegistry', emailHashA)).catch(() => {})]
              : []),
          ]);
          await deleteUser(auth.currentUser).catch(() => {});
        }
      } catch {
        if (userA) {
          await deleteUser(userA).catch(() => {});
        }
      }
    }
  }
  process.exit(0);
}

run().catch((err) => {
  console.error('Live E2E account creation test failed:', err);
  process.exit(1);
});
