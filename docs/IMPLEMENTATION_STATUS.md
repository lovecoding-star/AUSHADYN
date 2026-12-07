# AUSHADYN implementation status

Audit date: 2026-12-07

## Completed and verified

- Inventory and medicine create/edit/delete workflows, validation, authorization and durable actor-attributed audit history.
- Recommendation review, approval/rejection, source dispatch, destination receipt, discrepancy reconciliation and completion. Approval does not move stock; destination stock is added only after receipt. Duplicate transitions are rejected.
- Administrator user search/filter/create/edit, role and facility assignment, activation/deactivation, self-elevation denial and protection against removing the last active administrator.
- Profile editing and verified password changes. Password, active-state, role and facility-access changes revoke existing account sessions.
- Facility managers are restricted to their assigned facility; multiple manager accounts may share a facility.
- Reports filter persisted records by inclusive UTC date range, facility, medicine and report type. CSV includes the filtered rows; PDF output is through the browser print dialog.
- MongoDB integration tests use an isolated `mongodb-memory-server` replica set. They cover inventory and medicine audit, transfer lifecycle and duplicate guards, user permissions/session revocation, reports, authentication and predictions.
- Backend test suite: **15 passed, 0 failed**. Frontend lint and production build passed. Vite reports an existing large JavaScript chunk (about 1.01 MB) but the build succeeds.
- Browser verification: login split-screen and mobile layout at 360, 375, 390 and 430 CSS pixels; desktop login at 1024, 1280, 1366 and 1440 pixels; dashboard at 390 and 1366 pixels. Measured no horizontal overflow at these viewports. The local hero image loaded and used `object-fit: cover`. A browser inventory edit updated stock and produced an actor-attributed audit event; changing the report date range changed the displayed result count.

The browser verification used the already-running Vite frontend and a temporary in-memory replica-set API with explicitly simulated UI-only records. The API process has been stopped after testing; these records were not written to a user's database.

## External setup still required

- `server/.env` is not present. Configure `MONGODB_URI` to an Atlas deployment or local MongoDB replica set, plus a unique `JWT_SECRET` of at least 32 characters.
- Run `npm run seed` only against a disposable demonstration database; it clears and recreates application collections.
- Start the API and confirm `GET /api/health` reports `healthy` before using the frontend.
- **An external/configured MongoDB deployment has not been tested.** In-memory replica-set integration tests verify MongoDB transactions and API behavior but do not verify Atlas credentials, network access, production indexes, backup/restore or deployment operations.

## Remaining limitations and safety notes

- This is a demonstration decision-support platform, not a clinical or production-certified inventory system. Recommendations require human review; no jurisdiction-specific pharmacy, regulatory, cold-chain or transport policy validation is implemented.
- Account password recovery is development-console-only; no email delivery or production recovery provider is configured.
- The PDF action opens the browser print dialog; there is no server-side PDF generator.
- Procurement recommendations do not model purchase-order fulfillment or supplier delivery.
- Do not enter patient data. Do not run the seed script against data that must be retained.

## Run locally

In PowerShell, configure `server/.env` first; use a MongoDB replica set:

```powershell
Copy-Item server\.env.example server\.env
# Set MONGODB_URI and replace JWT_SECRET and ADMIN_PASSWORD with private values.
Set-Location server
npm install
npm run seed
npm run dev
```

In another PowerShell terminal:

```powershell
Set-Location frontend
npm install
npm run dev -- --host 127.0.0.1
```

Open `http://127.0.0.1:5173`. Seeding is destructive and only suitable for a disposable database.
