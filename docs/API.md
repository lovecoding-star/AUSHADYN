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
- `POST /auth/password-reset/request` — `{ "email": "..." }`; available only when development reset mode is explicitly enabled. The one-time link is logged to the API console, not emailed or returned in the response.
- `POST /auth/password-reset/confirm` — `{ "token": "...", "password": "..." }`; consumes a valid, unexpired development reset link.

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

## Error shape

Errors return `{ "error": "..." }`. Request validation may also include a `details` array with field paths and validation messages. Never rely on client-side role checks; the API enforces authorization.
