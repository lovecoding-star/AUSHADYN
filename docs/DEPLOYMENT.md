# Deployment

## MongoDB

Use MongoDB Atlas or another replica-set deployment. Transfer approvals require multi-document transactions. Create a database user with only the permissions needed by this application and restrict network access to the API deployment.

## API

Use Node.js 20 or newer. Copy `server/.env.example` to `server/.env` for local work; configure environment variables in the hosting platform for deployment:

- `MONGODB_URI` — production database URI.
- `JWT_SECRET` — at least 32 random characters; keep it private and rotate deliberately.
- `JWT_EXPIRES_IN` — access-token lifetime (default `1h`).
- `CORS_ORIGINS` — comma-separated exact frontend origins.
- `PORT` — hosting platform's port.
- `ADMIN_EMAIL`, `ADMIN_PASSWORD` — optional administrator provisioned by seeding; use a strong unique password of at least 12 characters.
- `FACILITY_MANAGER_EMAIL`, `FACILITY_MANAGER_PASSWORD`, `FACILITY_MANAGER_FACILITY` — optional demo manager account.
- `PASSWORD_RESET_MODE` — development-only `development` mode logs one-time reset links to the API console. It is disabled whenever `NODE_ENV=production`; no email provider is implemented.

Start the API with `npm start` from `server/`. Seed a new demonstration database with `npm run seed`; this deletes and recreates all application collections. The seed script refuses to run when `NODE_ENV=production` unless `SEED_CONFIRM=YES` is explicitly supplied. Avoid production seeding.

## Frontend

Set `VITE_API_URL` to the deployed API base including `/api`, then build:

```powershell
cd frontend
npm ci
npm run build
```

Deploy `frontend/dist` to a static host and add its exact origin to `CORS_ORIGINS`. Ensure client-side routing falls back to `index.html`. Keep the API on HTTPS and do not include server secrets in frontend build variables.

## Operational checks

- `GET /api/health` must return HTTP 200 and `status: healthy`.
- Ensure backups and database access controls are in place.
- Set a restrictive CORS allowlist and strong JWT secret.
- Keep all demo data clearly separated from real inventory; do not enter patient data.
- Configure an email delivery provider before enabling production password-reset delivery; the current recovery workflow intentionally does not send email.
