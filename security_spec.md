# Bob Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity & Email Verification Gate**: Every Firestore read and write requires an authenticated user with `request.auth.token.email_verified == true`.
2. **Master Gate Relational Ownership**: Household members (`/workspaces/{workspaceId}/members/{memberId}`), pantry items (`/workspaces/{workspaceId}/pantry/{itemId}`), errands (`/workspaces/{workspaceId}/errands/{errandId}`), AI chat messages (`/workspaces/{workspaceId}/messages/{messageId}`), and household family chat messages (`/workspaces/{workspaceId}/familyMessages/{messageId}`) cannot be read or written unless the parent `/workspaces/{workspaceId}` document exists and has `ownerUid == request.auth.uid`.
3. **PII Isolation**: User email addresses and account metadata live exclusively in `/users/{userId}/private/profile`, accessible only when `request.auth.uid == userId`.
4. **Immutable Ownership & Creation Timestamps**: `ownerUid`, `workspaceId`, `uid`, and `createdAt` can never be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
5. **Strict Schema & Volumetric Bounds**: All document keys are strictly allowlisted (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), IDs match `^[a-zA-Z0-9_\-]+$` with length <= 128, and all strings/numbers (including compressed avatar photo data URLs <= 80,000 bytes) have strict bounds.
6. **Query Enforcer**: `allow list` rules explicitly validate `resource.data.ownerUid == request.auth.uid`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Result in PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/workspaces/uid1/errands/err_1` or `/workspaces/uid1/familyMessages/m1` with `auth = null`.
2. **Unverified Email Spoof**: Writing to `/workspaces/uid1` when `request.auth.uid == "uid1"` but `request.auth.token.email_verified == false`.
3. **Cross-Tenant Workspace Hijack**: User `uid2` attempts to read or create `/workspaces/uid1/members/mem1`.
4. **OwnerUid Spoofing on Create**: User `uid1` creates `/workspaces/uid1/familyMessages/m1` with `ownerUid: "uid2"`.
5. **Orphaned Subcollection Write**: User `uid1` creates `/workspaces/nonexistent_ws/members/m1` without an existing parent workspace owned by `uid1`.
6. **Shadow / Ghost Field Injection**: User `uid1` creates or updates a member or errand with `{ ..., isAdmin: true }`.
7. **ID Poisoning Attack**: User `uid1` creates `/workspaces/uid1/members/../../bad$id` or a 300-character document ID.
8. **Immutable Field Mutation**: User `uid1` updates a household member changing `ownerUid`, `workspaceId`, or `createdAt`.
9. **Client-Spoofed Timestamp**: User `uid1` creates a family message with `createdAt: Timestamp(2020-01-01)` instead of `request.time`.
10. **Value Poisoning / Resource Exhaustion**: User `uid1` writes `avatarPhotoUrl` > 80,000 characters or `title` > 160 characters or `quantity: -50`.
11. **PII Blanket Read Scrape**: Authenticated user `uid2` attempts `get` on `/users/uid1/private/profile`.
12. **Chat Message Role Spoofing / Oversized Payload**: User `uid1` creates a `ChatMessage` with `role: "system"` or `text` > 12,000 characters, or tries to update an immutable `messages` or `familyMessages` doc.
