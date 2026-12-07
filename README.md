# AUSHADYN

AUSHADYN is an AI-powered medicine supply intelligence platform and a responsive healthcare supply decision-support demonstration. It combines MongoDB-backed inventory and consumption records with explainable forecasting, expiry checks, transfer proposals and procurement recommendations. All seeded facilities and operational records are simulated; recommendations require human review.

**Smarter Supply. Safer Care.**

## Stack

- Frontend: React, TypeScript, Vite, Recharts and Lucide.
- API: Node.js 20+, Express 5 and Mongoose.
- Database: MongoDB. Transfer approval uses transactions, so use Atlas or a MongoDB replica set.
- `backend/` contains the retained FastAPI/SQLite prototype. The AUSHADYN frontend uses the Express API in `server/`.

## Run locally

1. Start a MongoDB Atlas cluster or local replica set and obtain its connection URI.
2. Configure the API environment:

   ```powershell
   Copy-Item server\.env.example server\.env
   ```

   Set `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters, and an administrator email/password. The seed administrator password must be at least 12 characters. Never commit `server/.env`.
3. Install, seed the demonstration database, and start the API:

   ```powershell
   cd server
   npm install
   npm run seed
   npm run dev
   ```

   Seeding clears and recreates the application collections. Do not run it against a database containing data you need.
4. In another terminal, start the frontend:

   ```powershell
   cd frontend
   npm install
   npm run dev -- --host 127.0.0.1
   ```

   Open `http://127.0.0.1:5173`. The frontend defaults to `http://127.0.0.1:4000/api`; set `VITE_API_URL` before building if the API is elsewhere.

## Accounts and access

- Administrator accounts are created by the seed script from `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- Public registration creates **facility-manager** accounts only and requires a facility selection. Administrator privileges cannot be self-assigned.
- Optionally create a facility-manager seed account with `FACILITY_MANAGER_EMAIL`, `FACILITY_MANAGER_PASSWORD`, and `FACILITY_MANAGER_FACILITY` (`FAC-A`, `FAC-B`, or `FAC-C`).
- Sign in through the application at `/login`. The API returns a short-lived JWT; “Remember me” stores it in local storage, otherwise it is limited to the browser session.
- Password recovery does not send email. In development, set `PASSWORD_RESET_MODE=development`; request a link on `/forgot-password` and copy the one-time URL from the API console into `/reset-password`. Reset links expire after 20 minutes. Recovery is disabled in production until an email-delivery provider is implemented.

## Challenge demonstration data

The seed script creates the reproducible Medicine X/Y/Z scenario across facilities A/B/C: Medicine X has 5/100/20 units, Medicine Y has 80/10/15, and Medicine Z has 20/15/120. It also generates 90 days of daily consumption history and multiple expiry-tracked batches. The intelligence services assess demand, expiry, safety stock, and lead time before generating proposals. Approval does not move stock: the source is deducted at dispatch, destination inventory is created after a confirmed receipt, and completion follows reconciliation. Seed runs clear and recreate application collections, so use only a disposable demonstration database.

## Validation

```powershell
cd server
npm test

cd ..\frontend
npm run build
npm run lint
```

The backend suite includes MongoDB-backed API workflows using an isolated in-memory replica set. The first run downloads a local MongoDB server binary; test records are discarded when the suite ends. This verifies application behavior against MongoDB, but does not verify connectivity, configuration, backups, or deployment behavior for an external database. To check a configured database, start the API and verify `GET /api/health` reports `healthy`.

## Documentation

- [API reference](docs/API.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Intelligence algorithms](docs/ALGORITHMS.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Implementation checklist and verified gaps](docs/IMPLEMENTATION_STATUS.md)
- [Image credits](IMAGE_CREDITS.md)

## Responsible use

This project is a demonstration, not a clinical system. Do not enter patient data. Forecasts are deterministic business-rule outputs from simulated operational data, not machine-learning guarantees, clinical advice or authorisation to move or purchase medicines.
