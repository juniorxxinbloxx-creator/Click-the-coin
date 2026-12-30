import type { User } from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { createInitialSave, getEffectiveMps } from '../game/economy';
import type { PlayerSaveData } from '../game/types';
import { validateRegistrationOnServer } from './adminService';
import {
  isReservedOwnerUsername,
  isUsernameAvailable,
  isValidUsernameFormat,
  loadPlayerCloudSave,
  sanitizeSavePayload,
  validateProgressOnServer,
  VERIFIED_OWNER_USERNAME,
} from './cloudSync';
import {
  db,
  EmailAuthProvider,
  getFriendlyErrorMessage,
  linkWithCredential,
  OperationType,
  reportAuthDiagnosticToServer,
} from './firebase';

export interface UserAccountRecord {
  uid: string;
  email: string;
  emailHash: string;
  emailVerified: boolean;
  username: string;
  isVerifiedOwner: boolean;
  passwordCredentialLinked: boolean;
  authProviders: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export type AccountIdentificationResult =
  | {
      status: 'existing_account';
      save: PlayerSaveData;
      account: UserAccountRecord | null;
      emailHash: string;
      emailVerified: boolean;
      needsBackfill: boolean;
    }
  | {
      status: 'needs_signup';
      email: string;
      emailHash: string;
      emailVerified: boolean;
      isOwner: boolean;
    }
  | {
      status: 'email_conflict';
      reason: string;
    }
  | {
      status: 'missing_email';
      reason: string;
    };

export interface PasswordValidationResult {
  valid: boolean;
  checks: {
    minLength: boolean;
    maxLength: boolean;
  };
  errors: string[];
}

function toMs(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value && typeof value === 'object' && 'toMillis' in value) {
    try {
      return (value as Timestamp).toMillis();
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export async function sha256EmailHex(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const encoded = new TextEncoder().encode(normalized);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function validatePasswordStrength(password: string): PasswordValidationResult {
  const checks = {
    minLength: password.length >= 8,
    maxLength: password.length <= 128,
  };
  const errors: string[] = [];
  if (!checks.minLength) errors.push('Password must be at least 8 characters long.');
  if (!checks.maxLength) errors.push('Password must be 128 characters or fewer.');

  return {
    valid: checks.minLength && checks.maxLength,
    checks,
    errors,
  };
}

function mapFirebaseAuthLinkError(err: unknown): Error {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  void reportAuthDiagnosticToServer({
    context: 'link_password_credential',
    code,
    summary: err instanceof Error ? err.message : 'Credential link failed',
  });
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      'Email/Password sign-up is currently disabled on this project. Contact the administrator.'
    );
  }
  if (code === 'auth/weak-password') {
    return new Error('Password must be at least 8 characters long.');
  }
  if (code === 'auth/requires-recent-login') {
    return new Error(
      'For security, please sign out and sign back in before setting your password.'
    );
  }
  if (code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use') {
    return new Error(
      'This email address already has a registered password credential. Try signing in instead.'
    );
  }
  return new Error('Unable to save password credentials. Please try again.');
}

function parseAccountDoc(data: Record<string, unknown>, uid: string): UserAccountRecord {
  return {
    uid: String(data.uid || uid),
    email: String(data.email || ''),
    emailHash: String(data.emailHash || ''),
    emailVerified: data.emailVerified === true,
    username: String(data.username || ''),
    isVerifiedOwner: data.isVerifiedOwner === true,
    passwordCredentialLinked: data.passwordCredentialLinked === true,
    authProviders: Array.isArray(data.authProviders)
      ? data.authProviders.map(String).slice(0, 5)
      : ['google.com'],
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export async function getTokenVerifiedStatus(user: User): Promise<boolean> {
  try {
    const tokenRes = await user.getIdTokenResult();
    return tokenRes.claims?.email_verified === true;
  } catch {
    return Boolean(user.emailVerified);
  }
}

export async function identifyAuthenticatedAccount(params: {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  isServerVerifiedOwner: boolean;
}): Promise<AccountIdentificationResult> {
  const normalizedEmail = (params.email || '').trim().toLowerCase();
  if (!normalizedEmail) {
    return {
      status: 'missing_email',
      reason: 'An email address is required to identify or create your Click the Coin account.',
    };
  }

  const emailHash = await sha256EmailHex(normalizedEmail);

  const [playerSave, accountSnap, emailRegSnap] = await Promise.all([
    loadPlayerCloudSave(params.uid),
    getDoc(doc(db, 'accounts', params.uid)).catch(() => null),
    getDoc(doc(db, 'emailRegistry', emailHash)).catch(() => null),
  ]);

  if (playerSave) {
    if (emailRegSnap && emailRegSnap.exists()) {
      const regUid = String(emailRegSnap.data().uid || '');
      if (regUid && regUid !== params.uid) {
        return {
          status: 'email_conflict',
          reason:
            'This email address is already linked to a different player account ID. Access has been blocked to prevent account mixing.',
        };
      }
    }

    if (accountSnap && accountSnap.exists()) {
      const storedEmail = String(accountSnap.data().email || '').trim().toLowerCase();
      if (storedEmail && storedEmail !== normalizedEmail) {
        return {
          status: 'email_conflict',
          reason: 'Authenticated email does not match the registered email on this player ID.',
        };
      }
    }

    const account =
      accountSnap && accountSnap.exists()
        ? parseAccountDoc(accountSnap.data(), params.uid)
        : null;

    const needsVerificationSync =
      Boolean(account) && account!.emailVerified !== Boolean(params.emailVerified);

    return {
      status: 'existing_account',
      save: playerSave,
      account,
      emailHash,
      emailVerified: Boolean(params.emailVerified),
      needsBackfill: !accountSnap?.exists() || !emailRegSnap?.exists() || needsVerificationSync,
    };
  }

  // No players/{uid} document exists yet -> check if email is already claimed by another UID
  if (emailRegSnap && emailRegSnap.exists()) {
    const regUid = String(emailRegSnap.data().uid || '');
    if (regUid && regUid !== params.uid) {
      return {
        status: 'email_conflict',
        reason: `An account for ${normalizedEmail} already exists under another sign-in record. Duplicate accounts cannot be created.`,
      };
    }
  }

  // Signed-in user has not completed Click the Coin registration -> direct to Create Account page
  return {
    status: 'needs_signup',
    email: normalizedEmail,
    emailHash,
    emailVerified: Boolean(params.emailVerified),
    isOwner: params.isServerVerifiedOwner,
  };
}

export async function backfillExistingAccountRecords(params: {
  user: User;
  existingSave: PlayerSaveData;
  isServerVerifiedOwner: boolean;
}): Promise<UserAccountRecord | null> {
  const { user, existingSave, isServerVerifiedOwner } = params;
  const email = (user.email || '').trim().toLowerCase();
  if (!email || existingSave.ownerId !== user.uid) {
    return null;
  }

  const emailHash = await sha256EmailHex(email);
  const actualEmailVerified = await getTokenVerifiedStatus(user);
  const [accountSnap, emailRegSnap, lbSnap] = await Promise.all([
    getDoc(doc(db, 'accounts', user.uid)).catch(() => null),
    getDoc(doc(db, 'emailRegistry', emailHash)).catch(() => null),
    getDoc(doc(db, 'leaderboard', user.uid)).catch(() => null),
  ]);

  const ownerVerified =
    actualEmailVerified &&
    isServerVerifiedOwner &&
    existingSave.isVerifiedOwner === true &&
    existingSave.username.toLowerCase() === VERIFIED_OWNER_USERNAME;
  const canonicalUsername = ownerVerified ? VERIFIED_OWNER_USERNAME : existingSave.username;

  const providers = Array.from(
    new Set(
      user.providerData
        .map((p) => p.providerId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    )
  );
  if (providers.length === 0) providers.push('password');
  const passwordLinked = providers.includes('password');

  const batch = writeBatch(db);
  let hasWrites = false;

  if (ownerVerified && existingSave.username !== VERIFIED_OWNER_USERNAME) {
    batch.update(doc(db, 'players', user.uid), {
      username: VERIFIED_OWNER_USERNAME,
      isVerifiedOwner: true,
      updatedAt: serverTimestamp(),
    });
    if (lbSnap && lbSnap.exists()) {
      batch.update(doc(db, 'leaderboard', user.uid), {
        username: VERIFIED_OWNER_USERNAME,
        isVerifiedOwner: true,
        updatedAt: serverTimestamp(),
      });
    }
    hasWrites = true;
  }

  if (!accountSnap || !accountSnap.exists()) {
    batch.set(doc(db, 'accounts', user.uid), {
      uid: user.uid,
      email,
      emailHash,
      emailVerified: actualEmailVerified,
      username: canonicalUsername,
      isVerifiedOwner: ownerVerified,
      passwordCredentialLinked: passwordLinked,
      authProviders: providers.slice(0, 5),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    hasWrites = true;
  } else if (accountSnap.data().emailVerified !== actualEmailVerified) {
    batch.update(doc(db, 'accounts', user.uid), {
      emailVerified: actualEmailVerified,
      passwordCredentialLinked: passwordLinked,
      authProviders: providers.slice(0, 5),
      updatedAt: serverTimestamp(),
    });
    hasWrites = true;
  }

  if (!emailRegSnap || !emailRegSnap.exists()) {
    batch.set(doc(db, 'emailRegistry', emailHash), {
      uid: user.uid,
      emailHash,
      username: canonicalUsername,
      createdAt: serverTimestamp(),
    });
    hasWrites = true;
  }

  if (!hasWrites) {
    return accountSnap && accountSnap.exists()
      ? parseAccountDoc(accountSnap.data(), user.uid)
      : null;
  }

  try {
    await batch.commit();
  } catch (err) {
    void reportAuthDiagnosticToServer({
      context: 'backfill_account_records',
      operationType: OperationType.WRITE,
      path: `accounts/${user.uid}`,
      summary: err instanceof Error ? err.message : 'Backfill commit failed',
    });
    return null;
  }

  return {
    uid: user.uid,
    email,
    emailHash,
    emailVerified: actualEmailVerified,
    username: canonicalUsername,
    isVerifiedOwner: ownerVerified,
    passwordCredentialLinked: passwordLinked,
    authProviders: providers.slice(0, 5),
    createdAtMs: accountSnap?.exists() ? toMs(accountSnap.data().createdAt) : Date.now(),
    updatedAtMs: Date.now(),
  };
}

export async function createRegisteredAccount(params: {
  user: User;
  username: string;
  password: string;
  confirmPassword: string;
  isServerVerifiedOwner: boolean;
}): Promise<{ saved: PlayerSaveData; account: UserAccountRecord }> {
  const { user, username, password, confirmPassword, isServerVerifiedOwner } = params;
  const normalizedEmail = (user.email || '').trim().toLowerCase();

  if (!normalizedEmail) {
    throw new Error('An email address is required on your sign-in session.');
  }

  const trimmedUsername = username.trim();
  if (!isValidUsernameFormat(trimmedUsername)) {
    throw new Error('Username must be 3–20 letters, numbers, or underscores.');
  }

  if (
    isReservedOwnerUsername(trimmedUsername) &&
    (!isServerVerifiedOwner || trimmedUsername !== VERIFIED_OWNER_USERNAME)
  ) {
    throw new Error(
      'The username "junior_owner" is reserved exclusively for the verified site owner.'
    );
  }

  const alreadyHasPassword = user.providerData.some((p) => p.providerId === 'password');
  if (!alreadyHasPassword) {
    const pwdCheck = validatePasswordStrength(password);
    if (!pwdCheck.valid) {
      throw new Error(pwdCheck.errors[0] || 'Password must be at least 8 characters long.');
    }
    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }
  }

  // Server-side validation (verifies RS256 ID token, email presence, and owner username reservation)
  const serverCheck = await validateRegistrationOnServer(trimmedUsername);
  if (!serverCheck.ok) {
    throw new Error(serverCheck.reason || 'Registration could not be verified. Please try again.');
  }

  const emailHash = await sha256EmailHex(normalizedEmail);

  // Confirm email, UID, and username are not already claimed in Firestore
  const [available, existingPlayer, existingEmailReg] = await Promise.all([
    isUsernameAvailable(trimmedUsername, user.uid).catch(() => false),
    loadPlayerCloudSave(user.uid).catch(() => null),
    getDoc(doc(db, 'emailRegistry', emailHash)).catch(() => null),
  ]);

  if (existingPlayer) {
    throw new Error('An account already exists for this login. Reloading your existing profile.');
  }
  if (existingEmailReg && existingEmailReg.exists() && existingEmailReg.data().uid !== user.uid) {
    throw new Error('This email address is already registered to another account.');
  }
  if (!available) {
    throw new Error(`The username "${trimmedUsername}" is already taken. Please choose another.`);
  }

  // Link Firebase Auth Email/Password credential securely if not already linked (never stored in Firestore or logs)
  if (!alreadyHasPassword) {
    try {
      const cred = EmailAuthProvider.credential(normalizedEmail, password);
      await linkWithCredential(user, cred);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code !== 'auth/provider-already-linked') {
        throw mapFirebaseAuthLinkError(err);
      }
    }
  }

  await user.reload().catch(() => {});
  await user.getIdToken(true).catch(() => {});
  const actualEmailVerified = await getTokenVerifiedStatus(user);

  const ownerVerified =
    actualEmailVerified &&
    isServerVerifiedOwner &&
    serverCheck.isOwner === true &&
    trimmedUsername === VERIFIED_OWNER_USERNAME;

  const initialRaw = createInitialSave(user.uid, trimmedUsername);
  const clean = sanitizeSavePayload(
    {
      ...initialRaw,
      isVerifiedOwner: ownerVerified,
    },
    user.uid,
    ownerVerified
  );
  clean.username = trimmedUsername;
  clean.isVerifiedOwner = ownerVerified;

  const receipt = await validateProgressOnServer(null, clean);
  if (!receipt.accepted) {
    throw new Error(receipt.reason || 'Initial account state could not be validated.');
  }

  const providers = Array.from(
    new Set([
      ...user.providerData
        .map((p) => p.providerId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
      'password',
    ])
  ).slice(0, 5);

  const usernameKey = trimmedUsername.toLowerCase();
  const [existingUsernameDoc, existingAccountDoc, existingEmailRegDoc] = await Promise.all([
    getDoc(doc(db, 'usernames', usernameKey)).catch(() => null),
    getDoc(doc(db, 'accounts', user.uid)).catch(() => null),
    getDoc(doc(db, 'emailRegistry', emailHash)).catch(() => null),
  ]);

  if (
    existingUsernameDoc &&
    existingUsernameDoc.exists() &&
    existingUsernameDoc.data().ownerId !== user.uid
  ) {
    throw new Error(`The username "${trimmedUsername}" was just claimed by another player.`);
  }

  const batch = writeBatch(db);

  if (!existingUsernameDoc || !existingUsernameDoc.exists()) {
    batch.set(doc(db, 'usernames', usernameKey), {
      ownerId: user.uid,
      username: trimmedUsername,
      createdAt: serverTimestamp(),
    });
  }

  const initialMps = getEffectiveMps(clean);
  const initialMaxLifetime = Math.max(
    clean.maxLifetimeEarnings,
    clean.lifetimeEarnings,
    clean.balance
  );

  batch.set(doc(db, 'players', user.uid), {
    ownerId: user.uid,
    username: clean.username,
    balance: clean.balance,
    lifetimeEarnings: clean.lifetimeEarnings,
    maxLifetimeEarnings: initialMaxLifetime,
    moneyPerSecond: initialMps,
    runEarnings: clean.runEarnings,
    totalClicks: clean.totalClicks,
    clickUpgradeLevels: clean.clickUpgradeLevels,
    mpsUpgradeLevels: clean.mpsUpgradeLevels,
    ownedCoinIds: clean.ownedCoinIds,
    equippedCoinId: clean.equippedCoinId,
    claimedAchievementIds: clean.claimedAchievementIds,
    rebirthCount: clean.rebirthCount,
    loginStreak: clean.loginStreak,
    lastDailyClaimDate: clean.lastDailyClaimDate,
    isVerifiedOwner: clean.isVerifiedOwner,
    hasDoubleMoney: false,
    premiumPurchases: [],
    lastSavedAtMs: clean.lastSavedAtMs,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'leaderboard', user.uid), {
    userId: user.uid,
    username: clean.username,
    lifetimeEarnings: clean.lifetimeEarnings,
    maxLifetimeEarnings: initialMaxLifetime,
    moneyPerSecond: initialMps,
    rebirthCount: clean.rebirthCount,
    equippedCoinId: clean.equippedCoinId,
    coinsOwned: clean.ownedCoinIds.length,
    isVerifiedOwner: clean.isVerifiedOwner,
    updatedAt: serverTimestamp(),
  });

  const accountPayload = {
    uid: user.uid,
    email: normalizedEmail,
    emailHash,
    emailVerified: actualEmailVerified,
    username: clean.username,
    isVerifiedOwner: clean.isVerifiedOwner,
    passwordCredentialLinked: providers.includes('password'),
    authProviders: providers,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (existingAccountDoc && existingAccountDoc.exists()) {
    batch.update(doc(db, 'accounts', user.uid), {
      username: clean.username,
      emailVerified: actualEmailVerified,
      isVerifiedOwner: clean.isVerifiedOwner,
      passwordCredentialLinked: providers.includes('password'),
      authProviders: providers,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'accounts', user.uid), accountPayload);
  }

  if (existingEmailRegDoc && existingEmailRegDoc.exists()) {
    batch.update(doc(db, 'emailRegistry', emailHash), {
      uid: user.uid,
      emailHash,
      username: clean.username,
    });
  } else {
    batch.set(doc(db, 'emailRegistry', emailHash), {
      uid: user.uid,
      emailHash,
      username: clean.username,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    await reportAuthDiagnosticToServer({
      context: 'create_registered_account_commit',
      operationType: OperationType.CREATE,
      path: `players/${user.uid}`,
      code:
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code?: unknown }).code)
          : undefined,
      summary: error instanceof Error ? error.message : 'Batch commit failed',
    });
    throw new Error(
      getFriendlyErrorMessage(
        error,
        'Could not finish creating your player profile. Please check your username and try again.'
      )
    );
  }

  const nowMs = Date.now();
  return {
    saved: clean,
    account: {
      uid: user.uid,
      email: normalizedEmail,
      emailHash,
      emailVerified: actualEmailVerified,
      username: clean.username,
      isVerifiedOwner: clean.isVerifiedOwner,
      passwordCredentialLinked: providers.includes('password'),
      authProviders: providers,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    },
  };
}

export async function linkPasswordToExistingAccount(params: {
  user: User;
  password: string;
  confirmPassword: string;
  username: string;
  isVerifiedOwner: boolean;
}): Promise<UserAccountRecord> {
  const { user, password, confirmPassword, username, isVerifiedOwner } = params;
  const email = (user.email || '').trim().toLowerCase();
  if (!email) {
    throw new Error('An email address is required.');
  }

  const pwdCheck = validatePasswordStrength(password);
  if (!pwdCheck.valid) {
    throw new Error(pwdCheck.errors[0] || 'Password must be at least 8 characters long.');
  }
  if (password !== confirmPassword) {
    throw new Error('Passwords do not match.');
  }

  const alreadyLinked = user.providerData.some((p) => p.providerId === 'password');
  if (!alreadyLinked) {
    try {
      await linkWithCredential(user, EmailAuthProvider.credential(email, password));
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code !== 'auth/provider-already-linked') {
        throw mapFirebaseAuthLinkError(err);
      }
    }
  }

  await user.reload().catch(() => {});
  await user.getIdToken(true).catch(() => {});
  const actualEmailVerified = await getTokenVerifiedStatus(user);
  const emailHash = await sha256EmailHex(email);
  const providers = Array.from(
    new Set([
      ...user.providerData
        .map((p) => p.providerId)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
      'password',
    ])
  ).slice(0, 5);

  const accountRef = doc(db, 'accounts', user.uid);
  const accountSnap = await getDoc(accountRef).catch(() => null);
  const batch = writeBatch(db);

  if (accountSnap && accountSnap.exists()) {
    batch.update(accountRef, {
      uid: user.uid,
      email,
      emailHash,
      emailVerified: actualEmailVerified,
      username,
      isVerifiedOwner: actualEmailVerified && isVerifiedOwner,
      passwordCredentialLinked: true,
      authProviders: providers,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(accountRef, {
      uid: user.uid,
      email,
      emailHash,
      emailVerified: actualEmailVerified,
      username,
      isVerifiedOwner: actualEmailVerified && isVerifiedOwner,
      passwordCredentialLinked: true,
      authProviders: providers,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    await reportAuthDiagnosticToServer({
      context: 'link_password_account_update',
      operationType: OperationType.UPDATE,
      path: `accounts/${user.uid}`,
      summary: error instanceof Error ? error.message : 'Account update failed',
    });
    throw new Error(
      getFriendlyErrorMessage(error, 'Could not update your account security record.')
    );
  }

  return {
    uid: user.uid,
    email,
    emailHash,
    emailVerified: actualEmailVerified,
    username,
    isVerifiedOwner: actualEmailVerified && isVerifiedOwner,
    passwordCredentialLinked: true,
    authProviders: providers,
    createdAtMs: accountSnap?.exists() ? toMs(accountSnap.data().createdAt) : Date.now(),
    updatedAtMs: Date.now(),
  };
}
