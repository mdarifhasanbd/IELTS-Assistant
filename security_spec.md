# Security Specification: Albion IELTS Studio

## 1. Data Invariants
1. **Strict Ownership**: Every document under `/users/{userId}` and its subcollections (`dailyTasks`, `messages`, `vocabBank`, `practiceAttempts`, `newsDigests`) belongs exclusively to `userId`. No user can read, list, create, update, or delete another user's records.
2. **Master Gate**: No subcollection document can be created unless the parent `/users/{userId}` profile document exists.
3. **Verified Identity**: All authenticated operations require `request.auth != null && request.auth.token.email_verified == true`.
4. **Immutable Ownership & Creation Time**: `ownerId` must match `request.auth.uid` on create and must never change on update. `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
5. **Bounded Arrays & Strings**: Every string field has strict `.size()` bounds; array fields (`vocabUpgrades`, `keySentences`, `writingEssayAngles`) have strict `.size() <= MAX` limits and first-element type checks when non-empty.
6. **Terminal State Locking**: Once a `DailyTask` reaches `status == 'completed'`, it cannot be reverted or modified further by client updates.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read**: User B attempts `get` on `/users/userA/dailyTasks/task1` -> `PERMISSION_DENIED`.
2. **Cross-Tenant List Scraping**: User B attempts `list` on `/users/userA/messages` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creates `/users/userA/dailyTasks/task1` with `ownerId: "userB"` -> `PERMISSION_DENIED`.
4. **Unverified Email Spoof**: User with `email_verified: false` attempts to write `/users/userA` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost Field Injection**: User A creates `/users/userA` with extra field `isAdmin: true` -> `PERMISSION_DENIED` (`hasOnly` check).
6. **Path ID Poisoning**: User A writes to `/users/userA/vocabBank/` with a 500-char invalid ID containing `$` or `/` -> `PERMISSION_DENIED` (`isValidId` check).
7. **Orphaned Subcollection Write**: User A writes `/users/userA/dailyTasks/task1` before `/users/userA` exists -> `PERMISSION_DENIED` (`exists()` master gate).
8. **Timestamp Backdating**: User A creates a `TutorMessage` with `createdAt` set to a client-supplied past timestamp instead of `request.time` -> `PERMISSION_DENIED`.
9. **Immutable Field Mutation**: User A updates `/users/userA/dailyTasks/task1` changing `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: User A updates a `DailyTask` whose `existing().status == 'completed'` -> `PERMISSION_DENIED`.
11. **Value Poisoning / Type Mismatch**: User A updates `/users/userA` setting `targetBand: "nine"` (string instead of number) -> `PERMISSION_DENIED`.
12. **Unbounded Array / Payload Exhaustion**: User A creates a `NewsDigest` with `keySentences` containing 25 elements (> 6 max) or a 20KB `summaryEn` -> `PERMISSION_DENIED`.
