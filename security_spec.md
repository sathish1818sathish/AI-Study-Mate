# AI StudyMate Security Specification (Phase 0)

## Data Invariants
1. Every document in `users`, `documents`, `chat_history`, `quizzes`, `quiz_results`, `flashcards`, `study_notes`, and `learning_progress` belongs strictly to one authenticated, verified student (`userId == request.auth.uid`).
2. `users/{userId}` and `learning_progress/{userId}` require the document ID path parameter to match `request.auth.uid`.
3. Every `allow list` query evaluates `resource.data.userId == request.auth.uid` on the server rules side (never delegating security to client filters).
4. Immutable ownership (`userId`) and creation timestamps (`createdAt`, `uploadedAt`, `completedAt`) cannot be altered after creation.
5. Every timestamp field written by the client is verified strictly against `request.time`.
6. Every string has an explicit `.size()` cap and every array has a bounded maximum length.
7. Shadow/extra keys (e.g., `role`, `isAdmin`, `isVerified`) are rejected via strict `hasAll` / `hasOnly` on create and `affectedKeys().hasOnly()` on update.

## Dirty Dozen Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/documents/doc_123`.
2. User A creating `/documents/doc_999` with `userId: "user_B"`.
3. User A reading User B's PII profile `/users/user_B`.
4. User A listing `/quiz_results` without a `where('userId', '==', auth.uid)` filter.
5. Creating `/users/user_A` with shadow field `{ role: "admin" }`.
6. Updating `/flashcards/card_1` to reassign `userId` to `"user_B"`.
7. Updating `/documents/doc_1` with a forged `updatedAt` timestamp in the past.
8. Creating `/documents/bad$id!` containing invalid ID characters.
9. Creating `/chat_history/msg_1` with a 50 KB `content` string exceeding `maxLength`.
10. Creating `/quizzes/quiz_1` with 250 questions exceeding the 20-item bound.
11. Unverified email account attempting a write to `/documents/doc_2`.
12. Updating `/quiz_results/res_1` after completion (terminal record, immutable).
