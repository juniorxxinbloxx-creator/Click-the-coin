import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.CLICK_THE_COIN_NO_AUTO_START = '1';

async function run() {
  const { computeEmailSha256, isAuthorizedOwner } = await import('../server.ts');
  const { resolveAuthRouteState } = await import('../src/lib/authGate.ts');
  const { sha256EmailHex, validatePasswordStrength } = await import('../src/lib/authService.ts');
  const {
    buildDefaultUsernameForAccount,
    isGenuineRegisteredLeaderboardEntry,
    isReservedOwnerUsername,
    isValidUsernameFormat,
    sanitizeSavePayload,
  } = await import('../src/lib/cloudSync.ts');
  const { createInitialSave } = await import('../src/game/economy.ts');

  // 1. Client WebCrypto SHA-256 and server Node SHA-256 produce identical normalized email hashes
  const h1 = await sha256EmailHex('  Second.Player@Gmail.COM ');
  const h2 = computeEmailSha256('second.player@gmail.com');
  assert.equal(h1, h2);
  assert.match(h1, /^[a-f0-9]{64}$/);

  // 2. Simplified password rules enforce minimum 8 characters (letters, numbers, symbols all allowed)
  assert.equal(validatePasswordStrength('short7!').valid, false);
  assert.equal(validatePasswordStrength('1234567').valid, false);
  assert.equal(validatePasswordStrength('llx_gamer').valid, true);
  assert.equal(validatePasswordStrength('alllowercase').valid, true);
  assert.equal(validatePasswordStrength('ALLUPPERCASE').valid, true);
  assert.equal(validatePasswordStrength('12345678').valid, true);
  assert.equal(validatePasswordStrength('StrongPass2026!').valid, true);

  // 3. Username validation & owner reservation protection
  assert.equal(isValidUsernameFormat('ab'), false);
  assert.equal(isValidUsernameFormat('bad name!'), false);
  assert.equal(isValidUsernameFormat('Player_Two99'), true);
  assert.equal(isReservedOwnerUsername('junior_owner'), true);
  assert.equal(isReservedOwnerUsername('Junior_Owner'), true);
  assert.equal(isReservedOwnerUsername('player_two'), false);

  // 4. Registration gate route resolution (zero guest access)
  const firstVisit = resolveAuthRouteState('/', false);
  assert.equal(firstVisit.mode, 'signup');
  assert.equal(firstVisit.redirectPath, '/signup');

  const returningVisit = resolveAuthRouteState('/', true);
  assert.equal(returningVisit.mode, 'login');
  assert.equal(returningVisit.redirectPath, '/login');

  const newDeviceLogin = resolveAuthRouteState('/login', false);
  assert.equal(newDeviceLogin.mode, 'login');
  assert.equal(newDeviceLogin.redirectPath, '/login');

  const unauthAdmin = resolveAuthRouteState('/admin', false);
  assert.equal(unauthAdmin.mode, 'login');
  assert.equal(unauthAdmin.redirectPath, '/login');
  assert.equal(unauthAdmin.requestedAdmin, true);
  assert.ok(unauthAdmin.redirectNotice);

  const unauthShop = resolveAuthRouteState('/shop', false);
  assert.equal(unauthShop.mode, 'signup');
  assert.equal(unauthShop.redirectPath, '/signup');
  assert.ok(unauthShop.redirectNotice);

  // 5. Registered-only leaderboard hygiene filter
  assert.equal(
    isGenuineRegisteredLeaderboardEntry({
      userId: 'guest_uid',
      username: 'GuestPlayer',
      isVerifiedOwner: false,
    }),
    false
  );
  assert.equal(
    isGenuineRegisteredLeaderboardEntry({
      userId: 'e2e_uid',
      username: 'e2e_test_123',
      isVerifiedOwner: false,
    }),
    false
  );
  assert.equal(
    isGenuineRegisteredLeaderboardEntry({
      userId: 'owner_uid',
      username: 'junior_owner',
      isVerifiedOwner: true,
    }),
    true
  );
  assert.equal(
    isGenuineRegisteredLeaderboardEntry({
      userId: 'real_uid',
      username: 'llxincoin',
      isVerifiedOwner: false,
    }),
    true
  );

  const otherNamedOwner = buildDefaultUsernameForAccount(
    {
      uid: 'other_uid_999',
      displayName: 'Junior Owner',
      email: 'other@gmail.com',
    },
    false
  );
  assert.notEqual(otherNamedOwner.toLowerCase(), 'junior_owner');
  assert.equal(otherNamedOwner, 'Player_other_');

  const otherWithGuestName = buildDefaultUsernameForAccount(
    {
      uid: 'user_abc123',
      displayName: 'GuestPlayer',
      email: 'abc@gmail.com',
    },
    false
  );
  assert.equal(otherWithGuestName, 'Player_user_a');

  const verifiedOwnerName = buildDefaultUsernameForAccount(
    {
      uid: 'owner_uid_1',
      displayName: 'Anything',
      email: 'juniorxxinbloxx@gmail.com',
    },
    true
  );
  assert.equal(verifiedOwnerName, 'junior_owner');

  // 6. Client payload sanitization strips owner flags, premium coins, and binds UID
  const leakedOwnerSave = {
    ...createInitialSave('owner_uid_1', 'junior_owner'),
    balance: 999999,
    lifetimeEarnings: 999999,
    isVerifiedOwner: true,
    hasDoubleMoney: true,
    ownedCoinIds: ['bronze_starter', 'admin_coin', 'owner_coin'],
    equippedCoinId: 'owner_coin',
    premiumPurchases: ['x2_money', 'admin_coin', 'owner_coin'],
  };
  const sanitizedForOther = sanitizeSavePayload(leakedOwnerSave, 'second_uid_456', false);
  assert.equal(sanitizedForOther.ownerId, 'second_uid_456');
  assert.equal(sanitizedForOther.isVerifiedOwner, false);
  assert.equal(sanitizedForOther.hasDoubleMoney, false);
  assert.deepEqual(sanitizedForOther.premiumPurchases, []);
  assert.deepEqual(sanitizedForOther.ownedCoinIds, ['bronze_starter']);
  assert.equal(sanitizedForOther.equippedCoinId, 'bronze_starter');

  // 7. Server-side owner authorization enforces BOTH verified email AND original owner UID
  const prevEnvOwnerUid = process.env.AUTHORIZED_OWNER_UID;
  process.env.AUTHORIZED_OWNER_UID = 'original_owner_uid_001';

  assert.equal(
    await isAuthorizedOwner({
      uid: 'second_google_uid_002',
      email: 'otherplayer@gmail.com',
      emailVerified: true,
    }),
    false
  );

  assert.equal(
    await isAuthorizedOwner({
      uid: 'original_owner_uid_001',
      email: 'juniorxxinbloxx@gmail.com',
      emailVerified: false,
    }),
    false
  );

  assert.equal(
    await isAuthorizedOwner({
      uid: 'impostor_uid_003',
      email: 'juniorxxinbloxx@gmail.com',
      emailVerified: true,
    }),
    false
  );

  assert.equal(
    await isAuthorizedOwner({
      uid: 'original_owner_uid_001',
      email: 'juniorxxinbloxx@gmail.com',
      emailVerified: true,
    }),
    true
  );

  // Live Firestore usernames/junior_owner UID resolution check (no hardcoded UID)
  delete process.env.AUTHORIZED_OWNER_UID;
  const wrongUidAgainstLiveFirestore = await isAuthorizedOwner({
    uid: 'random_second_google_uid',
    email: 'juniorxxinbloxx@gmail.com',
    emailVerified: true,
  });
  assert.equal(wrongUidAgainstLiveFirestore, false);

  if (prevEnvOwnerUid !== undefined) {
    process.env.AUTHORIZED_OWNER_UID = prevEnvOwnerUid;
  }

  // 8. Live Firestore security rules verification for owner preservation, PII & leaderboard isolation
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
  assert.ok(liveOwnerUid && liveOwnerUid.length > 10, 'Original owner UID preserved in Firestore');

  const unauthAccountResp = await fetch(`${firestoreBase}/accounts/${encodeURIComponent(liveOwnerUid)}`);
  assert.equal(unauthAccountResp.status, 403, 'Private accounts collection rejects unauthenticated reads');

  const unauthEmailRegResp = await fetch(`${firestoreBase}/emailRegistry/${h1}`);
  assert.equal(unauthEmailRegResp.status, 403, 'Email registry rejects unauthenticated reads');

  const unauthPlayerResp = await fetch(`${firestoreBase}/players/${encodeURIComponent(liveOwnerUid)}`);
  assert.equal(unauthPlayerResp.status, 403, 'Player saves reject unauthenticated reads');

  const publicLeaderboardGet = await fetch(
    `${firestoreBase}/leaderboard/${encodeURIComponent(liveOwnerUid)}`
  );
  assert.equal(publicLeaderboardGet.status, 200, 'Public leaderboard entry is readable');

  const publicLeaderboardList = await fetch(`${firestoreBase}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'leaderboard' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'lifetimeEarnings' },
            op: 'GREATER_THAN_OR_EQUAL',
            value: { doubleValue: 0 },
          },
        },
        limit: 10,
      },
    }),
  });
  assert.equal(publicLeaderboardList.status, 200, 'Public leaderboard query succeeds while logged out');

  const unauthLeaderboardWrite = await fetch(
    `${firestoreBase}/leaderboard/${encodeURIComponent(liveOwnerUid)}?updateMask.fieldPaths=lifetimeEarnings`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          lifetimeEarnings: { doubleValue: 999999999 },
        },
      }),
    }
  );
  assert.equal(unauthLeaderboardWrite.status, 403, 'Visitors cannot modify leaderboard records');

  const unauthLeaderboardCreate = await fetch(
    `${firestoreBase}/leaderboard?documentId=fake_visitor_entry`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          userId: { stringValue: 'fake_visitor_entry' },
          username: { stringValue: 'FakeVisitor' },
          lifetimeEarnings: { doubleValue: 999999 },
        },
      }),
    }
  );
  assert.equal(unauthLeaderboardCreate.status, 403, 'Visitors cannot create leaderboard records');

  console.log('All auth isolation, registration gate, leaderboard hygiene, and Firestore rules tests passed.');
  process.exit(0);
}

run().catch((err) => {
  console.error('Auth isolation test failed:', err);
  process.exit(1);
});
