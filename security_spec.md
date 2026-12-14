# PrintSight Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. Every `/employeePreferences/{userId}` document is strictly private to the authenticated employee whose `request.auth.uid == userId`.
2. Collection-wide listing (`allow list`) on `/employeePreferences` is forbidden (`false`) to eliminate cross-employee enumeration.
3. All write operations (`create`, `update`, `delete`) require a verified email token (`request.auth.token.email_verified == true`).
4. `userId` and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must match `request.time`.
5. `themeMode` is strictly constrained to `['light', 'dark', 'system']`.
6. No shadow or undocumented fields are permitted (`hasAll` + `hasOnly` on every write).

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Be Denied)
1. **Unauthenticated Read/Write**: Missing `request.auth` attempting `get` or `create` on `/employeePreferences/emp_01`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` attempting `create` or `update`.
3. **Cross-Employee Read**: Authenticated `emp_02` attempting `get` on `/employeePreferences/emp_01`.
4. **Collection Scraping**: Authenticated `emp_01` attempting `list` on `/employeePreferences`.
5. **Identity Spoofing on Create**: `emp_01` writing `userId: "emp_02"` inside `/employeePreferences/emp_01`.
6. **Path ID Poisoning**: Attempting `create` with a 200-char or regex-invalid document ID (`../admin`).
7. **Shadow Field Injection**: Including extra key `role: "admin"` or `isVerified: true` in create/update payload.
8. **Invalid Theme Enum**: Setting `themeMode: "neon"` instead of `light | dark | system`.
9. **Oversized String DoS**: Sending a 500-char `displayName` (`maxLength: 120`) or 200-char `department` (`maxLength: 80`).
10. **Immutable Field Tampering**: Updating `createdAt` or `userId` on an existing document.
11. **Client Timestamp Forgery**: Setting `updatedAt` to a past client timestamp instead of `request.time`.
12. **Invalid Material ID Pattern**: Setting `activeMaterialId: "PLA; DROP TABLE"` violating `^[a-z0-9\-]+$`.
