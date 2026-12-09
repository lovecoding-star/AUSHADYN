# Express API reference

Base URL: `http://127.0.0.1:4000/api`. All endpoints except health, login, registration, recovery and facility choices for registration require `Authorization: Bearer <JWT>`.

## Authentication

- `POST /auth/login` — `{ "email": "...", "password": "..." }`; returns a one-hour JWT and user identity.
- `GET /auth/facilities` — active facilities for the registration form.
- `POST /auth/register` — `{ "fullName": "...", "email": "...", "password": "...", "facilityId": "<ObjectId>" }`; creates a facility manager only. Passwords require at least 12 characters.
- `GET /auth/me` — current account and assigned facility.
- `GET /profile`; `PUT /profile` — view and edit the signed-in user's name and email.
- `POST /profile/password` — verify the current password and change it. Changing a password revokes existing sessions.
- `GET /users` — administrator-only search and role/facility/active filters.
- `POST /users` — administrator creates an account; facility managers must be assigned to an active facility.
- `PUT /users/:userId` — administrator changes account details, role, active state or facility. A user's sessions are revoked when access changes; an administrator cannot elevate or deactivate their own account, and the last active administrator cannot be removed.
- `POST /auth/password-reset/request` — `{ "email": "..." }`; requests a six-digit OTP. Returns a generic response with `expiresInSeconds: 300` and `resendAfterSeconds: 60` to avoid revealing account existence.
- `POST /auth/password-reset/resend` — `{ "email": "..." }`; issues a replacement OTP after the 60-second cooldown, invalidating the previous code.
- `POST /auth/password-reset/verify` — `{ "email": "...", "otp": "123456" }`; validates a live OTP and returns a single-use, 10-minute `resetToken`.
- `POST /auth/password-reset/confirm` — `{ "resetToken": "...", "password": "..." }`; updates the password only when the server-issued verification grant is valid. Passwords require at least 12 characters and reset revokes existing sessions.

Recovery codes expire after 5 minutes, allow at most 5 incorrect attempts, and are stored as an HMAC hash. Request/resend endpoints are limited to 10 calls per 15 minutes per IP. Email is delivered through Resend; configure `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM` on the API server. A verified sender domain is required. Without working email configuration, the generic request response is still returned but no code is issued.

Logout is performed by clearing the client token. Tokens expire; there is no refresh or per-token revocation list. Password changes, deactivation, role changes and facility reassignment increment the account session version, invalidating that user's existing tokens.

## Facilities, medicines and inventory

- `GET/POST /facilities`; `GET/PUT/DELETE /facilities/:facilityId`
- Facility create/update fields include `facilityName`, `facilityType`, `address`, `city`, `state`, `postalCode`, `contactInformation` and `status`.
- `GET/POST /medicines`; `GET/PUT/DELETE /medicines/:medicineId`
- `GET /medicines/:medicineId/audit` — administrator-only medicine change history.
- `GET /inventory`; `GET /inventory/facility/:facilityId`
- `GET /inventory/batches`; `GET /inventory/audit`; `GET /inventory/:inventoryId/audit`
- `POST /inventory` — create a stock batch. Required fields: `facilityId`, `medicineId`, `batchNumber`, integer `quantityAvailable`, and `expiryDate`. Optional fields include `supplier`, `storageConditions`, `safetyStockLevel` and `supplierLeadTime`.
- `PUT /inventory/:inventoryId` — update an existing batch.
- `GET /consumption`; `GET /consumption/:facilityId/:medicineId`; `POST /consumption`

Facility managers are scoped to their assigned facility and cannot create inventory or consumption records for another site. Only administrators can create or edit facility and medicine records. Inventory create, update and deletion are transactionally recorded with actor, timestamp, changed values and audit snapshots; referenced operational batches cannot be deleted. Medicine deletions are blocked when operational records reference them.
Facility managers receive notifications associated with their assigned facility; administrators can review network-wide notifications.

## Intelligence and workflow

- `GET /predictions`; `GET /predictions/facility/:facilityId`; `POST /predictions/generate`
- `GET /expiry`; `GET /expiry/alerts`
- `GET /redistribution`; `POST /redistribution/generate`
- `POST /redistribution/:recommendationId/approve`; `POST /redistribution/:recommendationId/reject`
- `GET /transfer-requests`
- `GET /procurement`; `POST /procurement/generate`
- `POST /procurement/:recommendationId/approve`; `POST /procurement/:recommendationId/reject`
- `GET /notifications`
- `GET /dashboard/overview`; `GET /dashboard/inventory-trends`; `GET /dashboard/stockout-risks`; `GET /dashboard/expiry-summary`
- `GET /reports?type=inventory|consumption|stockout|expiry|transfers&startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&facilityId=<ObjectId>&medicineId=<ObjectId>`

Report dates are inclusive UTC calendar days. The report type determines the filtered event date: inventory audit occurrence, consumption date, saved forecast generation, batch expiry date, or any recorded transfer lifecycle timestamp. Dates default to the latest 30 days and ranges are limited to five years. Facility managers are restricted to their assigned facility. Medicine filtering is available for all report types.

## India Intelligence

- `GET /intelligence/locations/states` — active Indian states/UTs visible to the signed-in user.
- `GET /intelligence/locations/districts?stateId=<ObjectId>` — district catalog entries within a selected state.
- `GET /intelligence/locations/cities?stateId=<ObjectId>&districtId=<ObjectId>` — cities represented by permitted facilities.
- `GET /intelligence/summary?stateId=<ObjectId>&districtId=<ObjectId>&city=<name>&page=1&limit=100` — paginated facilities, regional inventory/risk metrics and redistribution opportunities.
- `GET /intelligence/facilities/:facilityId` — facility inventory, calculated stockout intelligence, expiry batches, procurement requirements and redistribution opportunities.
- `GET /intelligence/compare?leftStateId=<ObjectId>&leftDistrictId=<ObjectId>&rightStateId=<ObjectId>&rightDistrictId=<ObjectId>` — compares actual records for two permitted regions.

Facility-manager requests are constrained to the assigned facility in the backend. Facilities without usable coordinates remain visible in lists but are not rendered as map markers. The India district catalog is loaded by the additive geography migration. City options come from actual permitted facility records, not a worldwide city gazetteer. An empty region returns a successful zero-result summary.

The map defaults to Esri World Imagery satellite tiles and can switch to OpenStreetMap streets. Satellite imagery is a periodically updated basemap, not a live video or real-time imagery feed. Configure optional tile URL overrides with `VITE_SATELLITE_TILE_URL` and `VITE_MAP_TILE_URL`; retain the selected provider's attribution and usage terms.

Only administrators can approve or reject redistribution and procurement recommendations. Redistribution has a staged lifecycle:

1. Generate a recommendation and review it.
2. Administrator approves or rejects it. Approval creates a transfer but does not change stock.
3. The assigned source facility manager records dispatch details; source stock is deducted once.
4. The assigned destination facility manager confirms the received quantity. Destination stock is created only after this confirmation; a short receipt requires a discrepancy reason.
5. Receipt is reconciled, then the destination manager marks the transfer complete.

Each transition is guarded against repeat submissions and recorded with its actor and timestamp. Inventory updates, audit records, transfer history and notifications are committed in MongoDB transactions. Use a replica set, such as Atlas or a local replica set.

List endpoints accept `page` (default `1`) and `limit` (default `100`, maximum `500`). Paginated responses include `X-Total-Count`, `X-Page` and `X-Page-Size`. Validation errors return HTTP 400, unauthenticated requests 401, forbidden operations 403, missing resources 404, and state conflicts 409. The reports screen exports the filtered result set to CSV and uses the browser print dialog for PDF output.

## Health

- `GET /health` — reports API and MongoDB connection status; returns 503 while the database is unavailable.

The additive geography migration is run from `server` with `npm run migrate:geography`. Use `npm run migrate:geography -- --dry-run` to capture counts and preview changes without writing records or creating indexes. It loads the India state/UT and district reference catalogs, and links only known legacy demo facilities to Maharashtra. It does not reset collections or invent facility city/district assignments.

## Error shape

Errors return `{ "error": "..." }`. Request validation may also include a `details` array with field paths and validation messages. Never rely on client-side role checks; the API enforces authorization.
