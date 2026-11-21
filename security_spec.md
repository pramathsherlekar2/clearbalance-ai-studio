# ClearBalance Security Architecture & Payload-First Spec

## 1. Data Invariants
1. **Strict Personal Financial Isolation**: Personal bank profiles, imported bank statements, transactions, debt accounts, anomalies, calendar events, and import logs under `/users/{userId}/**` are strictly accessible ONLY by the authenticated, email-verified owner (`request.auth.uid == userId`). Membership in a shared household NEVER grants read/write access to another user's `/users/{otherUid}/**` records.
2. **Consent-Based Household Isolation**: `/households/{householdId}` and its subcollections (`/members`, `/expenses`, `/goals`) are strictly scoped to users present in `memberIds` (`size() <= 12`). Joining requires a valid `'active'` single-use token in `/householdInvites/{inviteCode}` bound atomically (`getAfter`) to that exact `householdId`.
3. **Zero-Trust Validation Blueprints**: Every document write (`create` & `update`) is gated by `isValid[Entity]` enforcing `hasAll`, `hasOnly`, data types, numeric bounds, regex IDs (`^[a-zA-Z0-9_\-]+$`), string length limits, and `affectedKeys().hasOnly(...)`.
4. **Temporal & Identity Integrity**: `createdAt` is immutable (`incoming().createdAt == existing().createdAt`) and timestamps match `request.time`. Owner/creator UIDs must equal `request.auth.uid` on creation and cannot be reassigned.
5. **Terminal State Locking**: Redeemed/revoked invites (`status != 'active'`) and completed goals (`status == 'completed'`) cannot be reopened or mutated.

## 2. Adversarial "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Cross-User Transaction Read**: User B attempts `get` on `/users/userA/transactions/tx1`.
2. **Cross-User Anomaly Spoof**: User B attempts `create` on `/users/userA/anomalies/anom1` with `userId: 'userA'`.
3. **Ghost Shadow Field**: Owner inserts `{ isVerifiedAdmin: true }` into `/users/userA/debts/d1`.
4. **Unverified Email Bypass**: User with `email_verified: false` attempts write on `/users/userA`.
5. **Fake Client Timestamp**: Client supplies backdated `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()`.
6. **Negative / Overflow Amount**: Owner attempts to create `/users/userA/transactions/tx2` with `amount: -500` or `amount: 999999999999`.
7. **Reopen Completed Goal**: Owner attempts to update a goal already at `status: 'completed'`.
8. **Unauthorized Household Join**: Outsider adds own UID to `/households/h1.memberIds` without an `'active'` matching invite in `/householdInvites`.
9. **Invite Replay Attack**: Outsider tries to reuse an `'accepted'` or `'revoked'` invite code in `/householdInvites`.
10. **Non-Admin Budget Override**: Regular household `'member'` attempts to alter `monthlyBudget` or `adminIds` on `/households/h1`.
11. **Oversized Document ID Poisoning**: Attacker writes document with 200-char or slash-injected ID.
12. **Blanket Query Scraping**: Signed-in non-member executes unfiltered collection list query on `/users/userA/transactions` or `/households` without matching membership constraint.
