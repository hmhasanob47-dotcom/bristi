# Security Specification — Clarity AI Focus Tracker

## 1. Data Invariants
1. **Strict Owner Isolation**: Every document in `/users/{userId}` and `/users/{userId}/sessions/{sessionId}` belongs exclusively to `userId`. Only an authenticated, email-verified user with `request.auth.uid == userId` may read, create, update, or delete their own records.
2. **No PII Storage**: User email addresses, phone numbers, and video/camera imagery are never stored in Firestore.
3. **Immutable Terminal Sessions**: Focus sessions represent completed or stopped historical telemetry. Once created, a session cannot be mutated (only read or deleted by the owner).
4. **Strict Payload Boundaries**: Every string field enforces explicit `.size()` bounds; numeric metrics enforce realistic min/max bounds; enum fields enforce explicit allowlists; shadow/extra fields are rejected via `hasAll` + `hasOnly`.
5. **Server Timestamp Integrity**: `updatedAt` (settings) and `createdAt` (sessions) must equal `request.time`.

## 2. Dirty Dozen Adversarial Payloads
1. Cross-user settings read (`userB` reads `/users/userA`) -> DENIED
2. Cross-user session create (`userB` writes `/users/userA/sessions/s1` with `ownerId: 'userA'`) -> DENIED
3. Owner spoofing (`userA` writes `ownerId: 'userB'` in own path) -> DENIED
4. Shadow field injection (`isAdmin: true` on `/users/userA`) -> DENIED
5. Poisoned session ID (`id: "a".repeat(200)` or containing `/$%`) -> DENIED
6. Unverified email write (`email_verified: false`) -> DENIED
7. Invalid alert sound enum (`alertSound: "scream"`) -> DENIED
8. Negative or absurd duration (`durationSeconds: -10` or `999999`) -> DENIED
9. Forged timestamp (`createdAt: 2020-01-01` instead of `request.time`) -> DENIED
10. Session mutation attempt (updating `status: "completed"` or `durationSeconds` after creation) -> DENIED
11. Unbounded title payload (`title: "x".repeat(500)`) -> DENIED
12. Unauthenticated list query on `/users/userA/sessions` -> DENIED
