# Mesgly Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path defaults to `allow read, write: if false;`.
2. **PII & Secret Isolation**: `users/{userId}` (holds `auth_token`, `telegram_id`, `coins`), `messages/{messageId}` (holds private confessions & clues), and `orders/{orderId}` (holds `sender_phone`, `trx_id`) are never readable or writable by unauthenticated or non-admin clients; `mesgly-api` accesses them via server-side credentials.
3. **Catalog Integrity**: `packages/{packageId}` allows public `get` only on valid IDs (`^[a-zA-Z0-9_\-]+$`, max 128 chars) and `list` only when `resource.data.active == true` (or admin). Writes require verified admin status.
4. **Payment Config Integrity**: `store_config/{configId}` allows public `get` exclusively for `configId == 'payment'`, forbids `list` to non-admins, and restricts writes to verified admins with strict key/type/size validation and `request.time`.
5. **Verified Admin Gate**: Admin privileges require `request.auth != null`, either an `/admins/{uid}` record OR (`request.auth.token.email_verified == true && request.auth.token.email == 'artheidstudio@gmail.com'`).
6. **Terminal Order Locking**: Once `orders/{orderId}.status` transitions away from `'pending'` (`'approved'` or `'rejected'`), non-immutable edits are blocked and `created_at` / `user_id` remain immutable.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Public User Read**: Unauthenticated `get(/users/84920153)` -> Denied (PII/token protection).
2. **Self-Assigned Admin**: Authenticated non-admin creating `/users/84920153` with `is_admin: true` -> Denied.
3. **Shadow Field Injection**: Updating `/packages/pack_100` with extra `{ hacked: true }` -> Denied by `keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`.
4. **Email Spoofing**: Token with `email: 'artheidstudio@gmail.com'` and `email_verified: false` writing `/store_config/payment` -> Denied.
5. **Unbounded List Scrape**: Unauthenticated `list(/packages)` querying inactive packages -> Denied (`resource.data.active == true`).
6. **Unfiltered Orders Scrape**: Non-admin `list(/orders)` -> Denied (sender_phone PII isolation).
7. **ID Poisoning**: `get(/packages/` + 2KB string + `)` -> Denied by `isValidId()`.
8. **Value Poisoning**: Writing `/packages/pack_100` with `name` > 80 chars or `price_bdt: "free"` -> Denied by `isValidPackage()`.
9. **Timestamp Forgery**: Creating `/orders/ord_1` with backdated `created_at` != `request.time` -> Denied.
10. **Terminal State Replay**: Updating `/orders/ord_1` from `approved` back to `pending` -> Denied by `existing().status == 'pending'`.
11. **Admin List Enumeration**: Non-admin `list(/admins)` -> Denied.
12. **Arbitrary Config Write**: Unauthenticated write to `/store_config/payment` replacing bKash/Nagad numbers -> Denied.
