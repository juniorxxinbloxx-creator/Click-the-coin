# Security Specification — Click the Coin

## 1. Data Invariants
1. **Owner Isolation (`/players/{userId}`)**: Only the verified Firebase user whose `request.auth.uid == userId` may read or modify their own save document. No PII (email, phone, address) is stored in `/players/{userId}`, `/leaderboard/{userId}`, or `/usernames/{usernameKey}`.
2. **Monotonic Lifetime Score**: `lifetimeEarnings` and `totalClicks` can never decrease during updates. `balance` and `runEarnings` must always be finite numbers `>= 0`.
3. **Leaderboard Atomicity (`/leaderboard/{userId}`)**: A player can only create or update their own `/leaderboard/{userId}` document when `getAfter(/databases/$(database)/documents/players/$(userId)).data` matches `username`, `lifetimeEarnings`, `rebirthCount`, `equippedCoinId`, and `coinsOwned`.
4. **Unique Username Reservations (`/usernames/{usernameKey}`)**: Lowercase username keys (`3-20` alphanumeric/underscore) can only be claimed if unused and owned by `request.auth.uid`.
5. **Strict Timestamps & Keys**: Every document enforces exact `hasAll` + `hasOnly` keys on creation, `affectedKeys().hasOnly(...)` on update, immutable `ownerId`/`userId`/`createdAt`, and server `request.time` for timestamps.
6. **Bounded Arrays & Maps**: `ownedCoinIds` is capped at 30 strings (`size() >= 1`), `claimedAchievementIds` is capped at 50 strings, and upgrade level maps are size-bounded (`size() <= 20`).
7. **New Year's Part 2 Release Gate (`timestamp.value(1798668000000)`)**: Server time `2026-12-30T22:00:00.000Z` (`2026-12-31 00:00:00 Africa/Gaborone`) gates Rebirths 11–15, `coin_2027` / `coin_2027_movies`, and Part 2 Wheel `5x`/`10x` temporary multipliers & `+$100B` transaction deltas, with monetary ceilings extended safely to `1e21 - 1` (`$999.99Qi`).

## 2. The Dirty Dozen Adversarial Payloads
1. **Unverified email write**: Verified user check blocks unverified accounts from writing `/players/{uid}`.
2. **Cross-user save hijack**: Authenticated user `B` attempts `update /players/A` → `PERMISSION_DENIED`.
3. **Shadow field injection**: Payload adds `"isAdmin": true` on `/players/{uid}` → blocked by `hasOnly`.
4. **Negative balance exploit**: Payload sets `"balance": -500` → blocked by `balance >= 0`.
5. **Score rollback**: Update lowers `lifetimeEarnings` below existing value → blocked by monotonic check.
6. **Rebirth jump exploit**: Update increments `rebirthCount` by `+5` in one write → blocked by `<= existing + 1`.
7. **Unbacked leaderboard spoof**: User writes `lifetimeEarnings: 999999999` to `/leaderboard/{uid}` without matching `/players/{uid}` write → blocked by `getAfter()`.
8. **Leaderboard impersonation**: User `B` writes `/leaderboard/A` → blocked by `userId == request.auth.uid`.
9. **Username steal**: User `B` overwrites `/usernames/champion` owned by User `A` → blocked (`allow update: if false`).
10. **ID poisoning**: Document ID exceeding 128 chars or containing invalid symbols → blocked by `isValidId()`.
11. **Array Denial-of-Wallet**: `ownedCoinIds` containing 500 elements → blocked by `.size() <= 30`.
12. **Client timestamp forgery**: `updatedAt` set to a forged client timestamp instead of `request.time` → blocked by `== request.time`.
