# Security Specification — SocialPost Pro

## Data Invariants
1. Every document under `/users/{userId}/...` belongs strictly to `{userId}` and can only be read or mutated by `request.auth.uid == userId` (with verified email on writes) or a verified administrator (`waqasfromus@gmail.com` with `email_verified == true` or listed in `/admins/{uid}`).
2. Raw OAuth access tokens and app secrets are never persisted in Firestore client documents; they remain encrypted server-side in Express storage.
3. User PII (`email`) is split into `/users/{userId}/private/info`, separate from `/users/{userId}` preferences.
4. App branding config (`/appConfig/branding`) is publicly readable for rendering but writable only by verified admins.
5. `ownerId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must equal `request.time`.
6. All IDs match `^[a-zA-Z0-9_\\-]+$` and `size() <= 128`. All strings and arrays have explicit upper size bounds.
7. Updates use explicit action allowlists (`affectedKeys().hasOnly(...)`) and validate the complete document shape via `isValid[Entity]()`.
8. Unverified email tokens cannot perform writes or claim bootstrapped admin privileges.

## Dirty Dozen Adversarial Payloads
1. **Identity Spoofing on Post Create**: User A tries to create `/users/userB/posts/p1` with `ownerId: "userB"`. -> DENIED.
2. **Shadow Field Injection on Profile**: User A creates `/users/userA` with extra field `isAdmin: true`. -> DENIED.
3. **Email Spoofing Admin Write**: Unverified account with `email: "waqasfromus@gmail.com"` and `email_verified: false` writes `/appConfig/branding`. -> DENIED.
4. **Cross-User PII Read**: User A reads `/users/userB/private/info`. -> DENIED.
5. **Cross-User List Scraping**: User A lists `/users/userB/posts`. -> DENIED.
6. **ID Poisoning**: User A creates `/users/userA/videos/<1500-char-id>`. -> DENIED.
7. **Timestamp Forgery**: User A creates `/users/userA/posts/p2` with `createdAt: "2020-01-01"`. -> DENIED.
8. **Immutable Field Hijack**: User A updates `/users/userA/posts/p1` changing `ownerId` to `"userC"`. -> DENIED.
9. **Value Poisoning on Update**: User A updates `/users/userA/videos/v1` setting `title` to a 5000-character string. -> DENIED.
10. **Array Flood on Post**: User A creates a post with 50 items in `targetAccountIds`. -> DENIED.
11. **Admin Registry Self-Promotion**: User A writes `/admins/userA`. -> DENIED.
12. **Unauthenticated Access**: Anonymous request reads `/users/userA/connectedAccounts/acc1`. -> DENIED.
