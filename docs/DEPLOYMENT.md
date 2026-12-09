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
- `EMAIL_PROVIDER=resend` — email provider used for recovery OTP delivery.
- `RESEND_API_KEY` — private Resend API key; configure as a secret in the hosting dashboard, never in the frontend.
- `EMAIL_FROM` — sender address such as `AUSHADYN <no-reply@mail.your-domain.com>` on a verified Resend domain.

Start the API with `npm start` from `server/`. Seed a new demonstration database with `npm run seed`; this deletes and recreates all application collections. The seed script refuses to run when `NODE_ENV=production` unless `SEED_CONFIRM=YES` is explicitly supplied. Avoid production seeding.

For password recovery, create a Resend account, add your sending domain, publish the SPF and DKIM records Resend provides, and verify the domain. Create an API key and configure the three email variables above in local `server/.env` or the production API environment. Test delivery from the browser's **Forgot password?** flow using an account mailbox you control. No real delivery can occur until both the API key and verified sender are configured.

For India Intelligence filters, run `npm run migrate:geography` from `server/` (or `npm run migrate:geography --prefix server` from the project root). This additive migration loads the India state/UT and district reference catalogs and links only recognized legacy demo facilities to Maharashtra. It does not guess district or city assignments for facility records. The city filter contains only cities from the permitted facility data.

India Intelligence defaults to Esri World Imagery satellite tiles and offers OpenStreetMap streets as an alternate layer. The satellite layer is periodically updated imagery, not a live feed. Optional public tile URL overrides are `VITE_SATELLITE_TILE_URL` and `VITE_MAP_TILE_URL`; use a provider appropriate for your deployment traffic and follow its attribution and licensing requirements.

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
- Recovery OTPs expire after five minutes, allow five incorrect attempts, and can be resent after 60 seconds. Keep Resend credentials and the sender configuration on the backend only.
