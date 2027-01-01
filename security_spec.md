# Aruna Billing — Firestore Security Specification

## Data Invariants
1. All reads and writes require a verified Firebase Auth user (`request.auth != null && request.auth.token.email_verified == true`) who is an active team member or the bootstrapped admin.
2. Users cannot self-assign `Admin` or `Accountant` roles on registration; new non-admin profiles default to `Viewer` and only `Admin` can change roles or active status.
3. PII in `/users/{userId}` is readable only by the user themselves or an `Admin`; listing `/users` is restricted to `Admin`.
4. `Viewer` users have read-only access to operational collections (`customers`, `rateCards`, `shipments`, `invoices`, `payments`, `routes`, `settings`) and cannot mutate records.
5. `Accountant` and `Admin` can create/edit operational records, except:
   - Seller `settings` mutations are restricted to `Admin`.
   - Once an `Invoice` leaves `Draft` status (i.e. `Finalised`, `Sent`, `Partially Paid`, `Paid`, `Cancelled`), its financial amounts, line items, route summaries, `invoiceNo`, and `customerSnapshot` are immutable—only payment status/balances (`paidAmountPaise`, `balanceDuePaise`, `status`, `updatedAt`) or cancellation can be updated.
   - `auditLogs` are append-only (`create` allowed for active members with `actorUid == request.auth.uid`, `update` and `delete` denied).
6. All document IDs are strictly validated (`^[a-zA-Z0-9_\-]+$`, max 128 chars), and every string/list field has explicit type and size bounds.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read on `/invoices/{id}`
2. Unverified email (`email_verified: false`) attempting write on `/customers/{id}`
3. Non-admin user creating `/users/{uid}` with `role: "Admin"`
4. Non-admin user updating `/users/{uid}` to escalate `role` to `"Admin"`
5. `Viewer` role attempting to create a `/shipments/{id}` record
6. `Viewer` role attempting to delete a `/customers/{id}` record
7. `Accountant` attempting to update `/settings/default`
8. Editing `grandTotalPaise` or `lines` on an already `Finalised` invoice
9. Injecting a ghost field (`isVerified: true`) into `/customers/{id}`
10. Oversized ID (`1500` chars) on `/shipments/{id}`
11. Spoofing `actorUid` in `/auditLogs/{id}` to another user's UID
12. Attempting to `update` or `delete` an existing `/auditLogs/{id}` entry
