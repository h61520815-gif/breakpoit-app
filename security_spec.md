# BreakPoint Firestore Security Specification

## 1. Data Invariants
1. Every document under `/users/{userId}` and `/users/{userId}/analyses/{analysisId}` belongs strictly to the authenticated owner (`request.auth.uid == userId` with `request.auth.token.email_verified == true` or `request.auth.token.firebase.sign_in_provider == 'password'`; anonymous and unverified OAuth accounts are denied).
2. `UserProfile` documents cannot be listed (`allow list: if false`) and cannot be read or written by any user other than `userId`.
3. `FinancialAnalysis` subcollection writes require the parent `/users/{userId}` document to exist (`exists(...)`), enforce strict key allowlists (`hasAll` / `hasOnly`), bounded string lengths, bounded line-item arrays (`<= 25`), immutable `ownerId` / `id` / `createdAt`, and server-enforced `request.time` timestamps.
4. `AiChatThread` documents under `/users/{userId}/aiChats/{chatId}` enforce identical owner verification (`isOwner(userId)`), parent user existence on create, bounded `messages` list (`<= 60`), bounded `summary` (`<= 4000` chars) and `analysisId` (`<= 128` chars), strict mode enum (`general`, `my_data`, `external`), and server-enforced `request.time` timestamps.
5. `AiUserMemory` documents under `/users/{userId}/aiMemory/{memoryId}` (`memoryId == 'default'`) store strictly non-sensitive lasting facts (`preferredLanguage`, `preferredCurrency`, `typicalProduct`, `businessType`) with owner isolation, bounded strings (`<= 120` chars), and server-enforced timestamps.
6. `ScenarioSet` documents under `/users/{userId}/scenarioSets/{scenarioSetId}` form a completely standalone data collection for Scenarios comparisons, strictly isolated per verified owner (`isOwner(userId)`), parent existence check on create, strict key allowlists (`planA` and `planB` with bounded `name <= 120` and bounded non-negative numeric/null fields), immutable `ownerId`/`id`/`createdAt`, and server-enforced `request.time` timestamps.
7. `MultiProductAnalysis` documents under `/users/{userId}/multiProductAnalyses/{multiProductId}` store standalone Multi-Product Break-Even basket analyses isolated from `analyses` and `scenarioSets`, enforcing `isOwner(userId)`, parent user existence on create, bounded `products` list (`>= 2 && <= 50`) with strict row shape, strict `results` object or null, immutable `ownerId`/`id`/`createdAt`, and `request.time` timestamps.

## 2. Adversarial Test Vectors ("Dirty Dozen" Payloads)
1. Unauthenticated read/write on `/users/uid1/analyses/a1`, `/users/uid1/scenarioSets/s1`, or `/users/uid1/multiProductAnalyses/mp1` -> `PERMISSION_DENIED`.
2. Unverified non-password account (`email_verified == false` and `sign_in_provider != 'password'`, including anonymous) write on `/users/uid1` -> `PERMISSION_DENIED`.
3. Cross-user read (`uid2` reading `/users/uid1`, `/users/uid1/aiChats/c1`, `/users/uid1/scenarioSets/s1`, or `/users/uid1/multiProductAnalyses/mp1`) -> `PERMISSION_DENIED`.
4. Cross-user list (`uid2` listing `/users/uid1/analyses`, `/users/uid1/aiChats`, `/users/uid1/scenarioSets`, or `/users/uid1/multiProductAnalyses`) -> `PERMISSION_DENIED`.
5. Identity spoofing on create (`uid1` writing `ownerId: "uid2"` inside `/users/uid1/scenarioSets/s1` or `/users/uid1/multiProductAnalyses/mp1`) -> `PERMISSION_DENIED`.
6. Ghost/shadow field injection (`isAdmin: true`) on `/users/uid1`, `/users/uid1/scenarioSets/s1`, or `/users/uid1/multiProductAnalyses/mp1` create or update -> `PERMISSION_DENIED`.
7. Mutable `ownerId`, `id`, or `createdAt` overwrite on update -> `PERMISSION_DENIED`.
8. Forged client timestamp (`createdAt != request.time`) on create -> `PERMISSION_DENIED`.
9. Forged `updatedAt != request.time` on update -> `PERMISSION_DENIED`.
10. Oversized ID poisoning (`analysisId`, `chatId`, `scenarioSetId`, or `multiProductId` > 128 chars or invalid characters) -> `PERMISSION_DENIED`.
11. Unbounded string/array payload (`notes` > 2000 chars, `planA.name` > 120 chars, `products` < 2 or > 50, or `aiChats.messages` > 60 items) -> `PERMISSION_DENIED`.
12. Orphaned subcollection write under `/users/uid1/analyses/a1`, `/users/uid1/scenarioSets/s1`, or `/users/uid1/multiProductAnalyses/mp1` when parent `/users/uid1` does not exist -> `PERMISSION_DENIED`.

