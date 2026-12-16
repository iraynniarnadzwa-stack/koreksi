# Firestore Security Specification (Multi-Role Guru & Admin)

## 1. Data Invariants
1. Every user profile under `/users/{userId}` belongs strictly to the authenticated user (`uid == request.auth.uid`), with PII (`email`, `nip`) readable only by the profile owner or a verified active Admin (`isAdmin()`).
2. Self-assigned privilege escalation is forbidden: non-bootstrap users may only create `/users/{userId}` with `role == 'teacher'` and `status == 'active'`, and may never mutate `role`, `status`, `uid`, `email`, or `createdAt`.
3. Only the verified primary admin (`iraynniarnadzwa@gmail.com` with `email_verified == true`) or an active `role == 'admin'` user can list all users, access/manage any teacher's exams and submissions, or update user `role` / `status`. The primary admin cannot be demoted or suspended.
4. Every `Exam` document under `/exams/{examId}` belongs to an authenticated active teacher (`ownerId == request.auth.uid`) or is managed by an active Admin.
5. Every `Submission` document under `/exams/{examId}/submissions/{submissionId}` cannot exist without a valid parent `/exams/{examId}` and inherits ownership from the parent exam (`get(...).data.ownerId`), readable/writable only by that owner or an active Admin.
6. Suspended teachers (`status == 'suspended'`) are blocked from creating, updating, or deleting exams and submissions.
7. Both `questions` and `answers` arrays are strictly bounded (`<= 100` items), and no shadow/ghost fields are allowed on create (`keys().hasOnly(...)`) or update (`affectedKeys().hasOnly(...)`).

## 2. Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/list on `/users`, `/exams`, or `/submissions`: `{ auth: null }` -> DENIED.
2. Unverified email admin spoof (`email == 'iraynniarnadzwa@gmail.com'`, `email_verified: false`) -> DENIED.
3. Teacher self-promotion on profile create (`role: 'admin'`) for non-bootstrap user -> DENIED.
4. Teacher privilege escalation on profile update (`{ role: 'admin', status: 'active' }`) -> DENIED.
5. Teacher reading/listing another teacher's `/users/{otherUid}` PII or `/exams` -> DENIED.
6. Suspended teacher creating or updating an exam or submission -> DENIED.
7. Ghost field injection on `/users`, `/exams`, or `/submissions` (`{ ..., isSuperAdmin: true }`) -> DENIED.
8. Oversized ID path poisoning (`/exams/${'a'.repeat(200)}`) -> DENIED by `isValidId`.
9. Client-forged timestamp on create/update (`createdAt` or `updatedAt != request.time`) -> DENIED.
10. Orphaned submission create for non-existent parent exam -> DENIED by Master Gate `exists/get`.
11. Cross-owner submission hijack (`ownerId != parent.ownerId`) -> DENIED.
12. Value poisoning (`percentage: 999`, `studentName: 'x'.repeat(500)`, or `answers.size() > 100`) -> DENIED.
