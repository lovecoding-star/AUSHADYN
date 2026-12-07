# Architecture

AUSHADYN consists of a React/Vite client and an Express/Mongoose API backed by MongoDB.

```text
Browser (React + TypeScript + Recharts)
  -> JSON REST API (Express, port 4000)
      -> JWT authentication + role/facility authorization
      -> deterministic forecasting and decision-support services
      -> Mongoose models and indexes
          -> MongoDB (aushadyn)
```

The client uses a configurable `VITE_API_URL`, defaulting to `http://127.0.0.1:4000/api`. It stores access tokens in local storage for “Remember me” sessions, or session storage otherwise. Authenticated requests attach a bearer token. UI role checks only control visibility; authorization is independently enforced by the API.

## Data model

- `HealthcareFacility` and `Medicine` describe network entities.
- `Inventory` stores individual facility/medicine batches, including quantity, expiry, supplier and local safety-stock/lead-time overrides.
- `ConsumptionHistory` stores dated demand observations.
- `Prediction`, `RedistributionRecommendation` and `ProcurementRecommendation` persist generated results and review status.
- `TransferRequest` records approved movements.
- `User` stores bcrypt password hashes, role, optional facility assignment and expiring hashed reset tokens.
- `Notification` stores operational notices.

The API aggregates active-facility batches for dashboard views. Expired quantities are reported separately and excluded from available stock and source transfer eligibility.

## Security boundaries

Passwords are hashed with bcrypt. JWTs use HS256 with an issuer, audience and expiration. `JWT_SECRET` must contain at least 32 characters. Public registration is restricted to facility-manager accounts; administrator accounts are provisioned from environment configuration during seeding. Facility managers are scoped to their assigned facility. Approval endpoints require administrator role.

Transfer approval uses a MongoDB transaction so batch inventory, transfer requests and recommendation state change atomically. A standalone MongoDB server does not support transactions; use MongoDB Atlas or configure a local replica set.

The previous `backend/` FastAPI/SQLite prototype remains in the repository for compatibility. The current frontend does not use it.
