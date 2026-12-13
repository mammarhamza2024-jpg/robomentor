# BenchForge Firestore Security Specification (Phase 0)

## 1. Data Invariants

1. **Zero-Trust Identity & Verification**: All database access requires an authenticated user (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`) whose `request.auth.uid` strictly matches `{userId}` in the document path.
2. **PII Isolation**: User email, display name, and profile photo URL live exclusively at `/users/{userId}/private/info` and cannot be read, listed, or written by any other user.
3. **Master Gate Ownership**: Every subcollection document (`artifacts`, `sections`, `messages`, `snapshots`) under `/users/{userId}/projects/{projectId}` — and every project-scoped `memories` document under `/users/{userId}/memories/{memoryId}` — requires the parent project document to exist (or be created atomically in the same batch) with `ownerId == request.auth.uid` and matching `projectId`.
4. **Immutable Ownership, Snapshots & Timestamps**: `ownerId`, `projectId`, `uid`, and `createdAt` cannot be modified after creation (except project reassignment only by verified owner on memories), and `snapshots` documents are strictly immutable after creation (`allow update: if false`). All `createdAt` and `updatedAt` timestamps must equal `request.time`.
5. **Bounded Payloads & Strict Schemas**: Every write validates required + allowed keys (`hasAll` / `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), valid enums (`experienceLevel`, `sectionId`, `kind`, `role`, `category`, `confidence`, `trigger`), valid ID regexes (`^[a-zA-Z0-9_\-]+$`), and explicit `.size()` bounds on every string, map, and list (`pinnedArtifacts.size() <= 40`).
6. **Secure List Queries**: Every `allow list` rule evaluates `resource.data.ownerId == request.auth.uid` directly without `get()` or `exists()` lookups.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)

1. **Unauthenticated Project Read/Write**: `request.auth == null` attempting `get` or `create` on `/users/u1/projects/p1`.
2. **Unverified Email Bypass**: Authenticated user `u1` with `email_verified: false` attempting `create` on `/users/u1/projects/p1`.
3. **Cross-Tenant Project Spoofing**: User `u2` attempting `get` or `create` on `/users/u1/projects/p1`.
4. **OwnerId Spoofing on Create**: User `u1` creating `/users/u1/projects/p1` with `ownerId: "u2"`.
5. **Shadow / Ghost Field Injection**: User `u1` creating `/users/u1/projects/p1` with extra field `isAdmin: true`.
6. **Path Variable ID Poisoning**: User `u1` creating `/users/u1/projects/bad$id/with/slash` or a 200-char `projectId` (> 128 chars).
7. **Timestamp Forgery**: User `u1` creating `/users/u1/projects/p1` with client-backdated `createdAt` (`Timestamp.fromDate(new Date('2020-01-01')) != request.time`).
8. **Immutable Field Mutation**: User `u1` updating `/users/u1/projects/p1` to change `ownerId` or `createdAt`.
9. **Value Poisoning on Update**: User `u1` updating `/users/u1/projects/p1` with `name: ""` (empty) or a 10,000-char `name` (> 140 maxLength) or invalid `experienceLevel: "Expert"`.
10. **Orphaned Subcollection Write**: User `u1` creating `/users/u1/projects/nonexistent-proj/artifacts/a1` when parent project does not exist.
11. **ProjectId Mismatch in Subcollection**: User `u1` creating `/users/u1/projects/p1/messages/m1` with `projectId: "p2"`.
12. **PII Cross-User Read**: User `u2` attempting `get` on `/users/u1/private/info`.
13. **Inventory Cross-Project Allocation Forgery**: User `u1` creating `/users/u1/allocations/a1` referencing a nonexistent or foreign `projectId`.
14. **Immutable Audit Log Tampering**: User `u1` attempting `update` on `/users/u1/inventoryEvents/e1` to alter purchase cost or quantityDelta.
15. **Negative Stock / Over-Bound Injection**: User `u1` creating `/users/u1/inventory/i1` with `totalQuantity: -5` or oversized `pinNames` list (`size > 40`).

