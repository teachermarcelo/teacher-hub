# Teacher Hub Pro — Security Specification (Phase 0)

## Core Data Invariants
1. **Strict RBAC & PII Isolation**: Profiles (`/profiles/{uid}`) contain PII (`email`, `phone`) and may ONLY be read by the account owner (`uid == request.auth.uid`) or verified Super Admin (`marcellospropaganda@gmail.com` with `email_verified == true`). Non-admin users can NEVER self-assign `role: 'admin'`.
2. **Student Data Isolation (LGPD / Minor Protection)**: A student may ONLY read or list records where `resource.data.studentEmail == request.auth.token.email` (or `request.auth.token.email in resource.data.studentEmails`) with `email_verified == true`. A student can NEVER read another student's profile, submissions, grades, financial records, or messages.
3. **Immutable Original Submissions**: Once a submission is created, `originalText`, `originalFileName`, `originalFileUrl`, `teacherId`, `studentId`, `studentEmail`, and `createdAt` are immutable during teacher correction updates.
4. **Terminal State Protection**: Completed submissions (`status == 'completed'`) cannot be modified by students; only the teacher owner or Super Admin can reopen or adjust records.
5. **Immutable Audit Logs**: Documents in `/auditLogs/{logId}` are append-only (`allow update, delete: if false;`) and require `actorUid == request.auth.uid`.
6. **Temporal & Structural Integrity**: All `create` operations require `createdAt == request.time && updatedAt == request.time` (or `createdAt == request.time` for append-only entities), strict `hasAll`/`hasOnly` key allowlists, bounded string lengths, bounded array sizes, and `isValidId()` path validation on single-document operations.
7. **Zero `get()`/`exists()` inside `allow list`**: Every `allow list` rule evaluates strictly against `resource.data` and verified auth claims (`request.auth.uid`, `request.auth.token.email`, `email_verified == true`).

## Dirty Dozen Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Role Escalation on Registration**: Creating `/profiles/{uid}` with `role: 'admin'` by non-admin user.
2. **Role Mutation on Profile Update**: Updating `/profiles/{uid}` to change `role` from `'teacher'` to `'admin'`.
3. **Cross-Student PII Read**: Student A reading `/students/{studentBId}` belonging to Student B.
4. **Shadow Field Injection**: Creating `/classes/{classId}` with extra ghost field `isVerified: true`.
5. **Unverified Admin Email Spoof**: Accessing `/subscriptions/{subId}` with admin email when `email_verified == false`.
6. **ID Poisoning**: Creating `/links/{200-char-junk-id}` exceeding `isValidId` regex/length bounds.
7. **Original Document Tampering**: Teacher updating `/submissions/{subId}` and altering `originalText` or `originalFileName`.
8. **Student Grade Forgery**: Student updating `/submissions/{subId}` to alter `score` or `generalFeedback`.
9. **Audit Log Deletion / Tampering**: Attempting `update` or `delete` on `/auditLogs/{logId}`.
10. **Forged Timestamp**: Creating `/tasks/{taskId}` with client-fabricated `createdAt` not equal to `request.time`.
11. **Unbounded Array Resource Exhaustion**: Creating `/classes/{classId}` with 200 items in `studentEmails`.
12. **Cross-Tenant Financial Snooping**: Teacher B listing or reading `/financialRecords/{recId}` owned by Teacher A.
