# AUSHADYN — Smarter Supply. Safer Care.

**AI-Powered Medicine Supply Intelligence Platform**

AUSHADYN is a full-stack healthcare supply-chain management platform designed to prevent medicine shortages before they happen. It brings inventory levels, demand forecasts, expiry timelines and redistribution opportunities into a single operational workspace — giving healthcare administrators the signals they need to make better supply decisions.

---
## 🚀 Live Demo — AUSHADYN

Try the deployed application directly:

| Service | Link |
|---|---|
| **AUSHADYN — Live Frontend** | https://aushadyn.vercel.app/ |
| **India Intelligence Dashboard** | https://aushadyn.vercel.app/india-intelligence |
| **Backend API** | https://aushadyn.onrender.com |
| **Backend Health Check** | https://aushadyn.onrender.com/api/health |

### 🔐 Demo Login Credentials

Visit the [AUSHADYN Login Page](https://aushadyn.vercel.app) and use the demo account:

- **Email:** `admin@aushadyn.demo`
- **Password:** 'AushadynAdmin2026!Secure'.

*These credentials are intended for demonstration purposes.*

### Backend API

The production backend is hosted on Render:

**API Base URL:** https://aushadyn.onrender.com/api

**Health Check:** https://aushadyn.onrender.com/api/health

## The Problem

Medicine stockouts in healthcare networks cause preventable harm. The root causes are rarely dramatic — they are operational: stock is not tracked consistently, demand signals arrive too late, surplus sits in one facility while another runs short. AUSHADYN addresses these problems directly by connecting inventory data, consumption history and logistics context into one clear view.

---

## Key Features

| Feature | Description |
|---|---|
| **Inventory management** | Batch-level stock records with expiry dates, supplier details and audit trails |
| **Stockout predictions** | Deterministic forecasts from consumption history, safety stock and lead time |
| **Expiry intelligence** | FEFO-sorted batch timelines with quantity-at-risk estimates |
| **Redistribution network** | Rule-based surplus-to-shortage matching with approval workflow |
| **Procurement planning** | Suggested purchase quantities with lead-time and demand context |
| **India Intelligence** | Geographic facility map using OpenStreetMap and actual database records |
| **Role-based access** | Admin and facility-manager roles with server-enforced data scoping |
| **Audit history** | Full before/after audit trail for all inventory and medicine changes |
| **Reports** | Filterable operational reports exportable as CSV or PDF |
| **Transfer lifecycle** | Dispatch → receipt → reconciliation → completion workflow |

---

## Technology Stack

**Frontend**
- React 19 with TypeScript
- Vite 8 build tooling
- React Router v7
- Recharts (charts)
- React-Leaflet + Leaflet (interactive maps)
- Framer Motion (page transitions)
- Lucide React (icons)
- Tanstack React Query

**Backend**
- Node.js ≥ 20
- Express 5
- Mongoose 8 / MongoDB
- JSON Web Tokens (`jsonwebtoken`)
- bcryptjs (password hashing)
- Zod (request validation)
- Helmet, express-rate-limit

---

## System Architecture

```
AUSHADYN/
├── frontend/          React + Vite single-page application
│   ├── src/
│   │   ├── App.tsx    All components and application logic
│   │   ├── App.css    Complete stylesheet
│   │   └── main.tsx   Entry point
│   └── public/assets/ Static images
│
├── server/            Node.js + Express REST API
│   ├── src/
│   │   ├── server.js           Entry point and startup validation
│   │   ├── app.js              Express app, CORS, middleware
│   │   ├── routes/api.js       All API routes (~1 500 lines)
│   │   ├── models/index.js     Mongoose schemas
│   │   ├── middleware/
│   │   │   ├── auth.js         JWT sign/verify, requireRole
│   │   │   ├── errors.js       Error handler
│   │   │   └── validate.js     Zod request validation
│   │   ├── services/           Forecasting, expiry, redistribution engines
│   │   ├── seed/seed.js        Development data seed (destructive — read warning)
│   │   └── migrations/         Geography data import utilities
│   └── .env                    Local environment variables (not committed)
│
├── package.json       Root package — one-command dev startup
└── render.yaml        Render.com deployment configuration
```

---

## Data Models

| Model | Key Fields |
|---|---|
| `User` | email, passwordHash, role (admin/facilityManager), facilityId, sessionVersion |
| `HealthcareFacility` | facilityName, facilityType, city, state, latitude, longitude, status |
| `Medicine` | medicineName, genericName, category, unit, safetyStockLevel, supplierLeadTime |
| `Inventory` | facilityId, medicineId, batchNumber, quantityAvailable, expiryDate |
| `ConsumptionHistory` | facilityId, medicineId, date, quantityConsumed |
| `Prediction` | facilityId, medicineId, currentStock, daysUntilStockout, riskLevel |
| `RedistributionRecommendation` | sourceFacilityId, destinationFacilityId, suggestedQuantity, status |
| `TransferRequest` | Full dispatch/receipt/reconciliation lifecycle |
| `AuditEvent` | entityType, before, after, actorId, action, occurredAt |
| `State` / `District` | India geography for the Intelligence map |

---

## Prerequisites

- Node.js ≥ 20 (`node --version`)
- npm ≥ 10
- MongoDB running locally on port 27017, or a MongoDB Atlas connection string

---

## Installation

```bash
# Clone or open the project
cd AUSHADYN

# Install all dependencies (root + server + frontend)
npm run install:all
```

---

## Environment Variables

Copy the example file and fill in your values:

```bash
cp server/.env.example server/.env
```

**Required variables in `server/.env`:**

```env
PORT=4000
MONGODB_URI=mongodb://127.0.0.1:27017/aushadyn
JWT_SECRET=<generate: node -e "require('crypto').randomBytes(48).toString('base64url')|Write-Host">
JWT_EXPIRES_IN=1h
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
FRONTEND_URL=http://127.0.0.1:5173
EMAIL_PROVIDER=resend
RESEND_API_KEY=replace-with-your-resend-api-key
EMAIL_FROM=AUSHADYN <no-reply@your-verified-domain.example>
```

**Never commit `server/.env` to source control.** The `.gitignore` excludes it by default.

### Email setup for password recovery

Password recovery sends a six-digit OTP through the Resend email API. In Resend, add and verify the sender domain and publish the SPF/DKIM DNS records Resend provides. Create an API key, then set these values in `server/.env` locally or in the backend host's secret environment configuration:

- `EMAIL_PROVIDER=resend`
- `RESEND_API_KEY` — private Resend API key; backend only.
- `EMAIL_FROM` — sender in the form `AUSHADYN <no-reply@your-verified-domain.example>`, using an address on the verified domain.

Restart the backend after configuring the values. To test real delivery, open **Forgot password?** in the browser and request a code for an account whose mailbox you can access. The API returns a generic response to avoid account discovery; a code is sent only when the account is active, the provider is configured, and the sender is accepted. If email settings are missing or Resend rejects delivery, no OTP remains valid and the API logs a sanitized delivery error (never the code or recipient). A verified sender domain and a valid Resend API key are required for real email delivery.

To generate a secure JWT secret:
```bash
node -e "const c=require('crypto');console.log(c.randomBytes(48).toString('base64url'))"
```

---

## MongoDB Setup

### Local development
Start MongoDB (assuming it is installed):
```bash
# macOS / Linux with Homebrew
brew services start mongodb-community

# Windows — MongoDB is usually running as a Windows service
# Or start manually: mongod --dbpath C:\data\db
```

The application connects to `mongodb://127.0.0.1:27017/aushadyn` by default.

### Seed the database (first run only)

> **Warning:** The seed script deletes all existing data. Run it only on an empty or development database. It is never run automatically.

```bash
# Configure ADMIN_EMAIL and ADMIN_PASSWORD in server/.env first
npm run seed
```

The seed creates:
- 3 demonstration healthcare facilities
- 10 demonstration medicines
- 61 inventory batches
- 90 days of simulated consumption history
- Predictions, redistribution proposals, procurement suggestions
- The admin user account from `ADMIN_EMAIL` / `ADMIN_PASSWORD`

---

## Starting the Application

### One-command startup (recommended)

From the **project root**:

```bash
npm run dev
```

This starts both servers simultaneously via `concurrently`:
- **Backend** → `http://127.0.0.1:4000` (stable Node.js process)
- **Frontend** → `http://localhost:5173` (Vite HMR)

Logs from both are prefixed `[server]` and `[client]`. Press `Ctrl+C` to stop both. The combined command uses the stable backend start script rather than Node's file watcher, which was repeatedly restarting the API in this OneDrive workspace.

### Individual startup

```bash
# Backend only
npm start --prefix server

# Frontend only
npm run dev --prefix frontend
```

---

## Application URLs

| URL | Description |
|---|---|
| `http://localhost:5173` | Frontend (React SPA) |
| `http://127.0.0.1:4000/api` | Backend REST API base |
| `http://127.0.0.1:4000/api/health` | Backend health check |

---

## Demo Login Credentials

> These credentials are for the **demo administrator account** only. They demonstrate the application and do not access any real patient or clinical data.

| Field | Value |
|---|---|
| **Email** | `admin@aushadyn.demo` |
| **Password** | `AushadynAdmin2026!Secure` |
| **Login URL** | `http://localhost:5173/login` |
| **Role** | Administrator |
| **Dashboard** | Full network access — all 3 demo facilities, 10 medicines, predictions, redistribution |

**Tested and confirmed working.** The login form pre-fills the demo email for convenience.

---

## Authentication and User Roles

AUSHADYN uses JWT Bearer token authentication with two roles:

| Role | Permissions |
|---|---|
| `admin` | Full network access — all facilities, all data, user management |
| `facilityManager` | Scoped to their assigned facility — cannot access other facilities' data |

Tokens are signed with HS256, include audience/issuer claims, and expire after `JWT_EXPIRES_IN` (default: 1 hour). Tokens are stored in `localStorage` (remember me) or `sessionStorage` (session only).

### Registration

New accounts register at `/register` with:
- Full name
- Email address
- Password (minimum 12 characters)
- Assigned healthcare facility (must be an active facility in the database)

Registered accounts always receive the `facilityManager` role. Admin accounts are provisioned by an existing administrator.

### Password recovery

On **Forgot password?**, enter the account email and use the six-digit code sent to that mailbox. Codes expire after 5 minutes, are single-use, and allow at most 5 incorrect attempts. A resend is available after a 60-second cooldown; recovery requests are additionally limited to 10 per 15 minutes per IP. The server stores only a keyed OTP hash, and only a successful server-side OTP verification creates a short-lived reset authorization. Passwords require at least 12 characters; a reset revokes existing sessions. Unknown addresses receive the same generic response as known addresses.

Email delivery is performed by Resend in both development and production; there is no API-console OTP or reset-link fallback. Configure `EMAIL_PROVIDER`, `RESEND_API_KEY`, and `EMAIL_FROM` as described above. Without valid provider credentials and a verified sender, email recovery will not complete.

---

## Demo vs Normal User Experience

### Demo account (`admin@aushadyn.demo`)
- Sees the full demonstration dashboard with seeded facilities, inventory, predictions and redistribution proposals
- Marked with a **DEMO** badge in the navigation bar
- Has administrator-level access to all demo data

### Normal accounts (registered users)
- See their own facility's data only
- If no inventory has been recorded yet, see an **onboarding screen** with guided steps:
  1. Add Your First Facility
  2. Add Medicines
  3. Record Inventory
  4. Explore Dashboard
- Never see demo facilities or simulated inventory
- Analytics and predictions appear automatically once real data exists

Backend authorization enforces this isolation — `facilityManager` accounts can only query their assigned facility through every API endpoint.

---

## Adding a Facility and Managing Inventory

1. **Sign in** as an administrator or facility manager.
2. Navigate to **Facilities** → click **Add facility**.
3. Fill in the facility name, type, city and contact details.
4. Navigate to **Inventory** → click **Add inventory**.
5. Select the facility and a medicine from the dropdown.
6. Enter the batch number, available quantity, expiry date and supplier.
7. The dashboard and predictions update immediately.

---

## India Intelligence Map

The India Intelligence page at `/india-intelligence` shows permitted facility records on an interactive map.

**Current state:**
- The map shows all 3 demo facilities (coordinates near Maharashtra — these are simulated demonstration records).
- The additive geography migration loads the 36 Indian states/UTs and a 784-district reference snapshot, and links only recognized legacy demo facilities to Maharashtra:
  ```bash
  npm run migrate:geography --prefix server
  ```
- State and district filters use the reference catalogs. City options come from actual permitted facility records; the app does not invent city or district assignments when none are recorded.
- Selecting a facility marker opens its full inventory intelligence detail.
- The default satellite layer uses Esri World Imagery tiles; a Streets switch uses OpenStreetMap tiles. Tile URL overrides are `VITE_SATELLITE_TILE_URL` and `VITE_MAP_TILE_URL`, and provider attribution must remain visible.
- Satellite tiles are a periodically updated imagery basemap—not a real-time satellite feed. Imagery, OSM data and facility markers do not represent real medicine stock, inventory or supply availability.
- The India district reference snapshot is attributed and licensed in [INDIA-GEOGRAPHY-LICENSE.txt](./server/src/migrations/data/INDIA-GEOGRAPHY-LICENSE.txt). Its source is the [Indian Government Directory district listing](https://igod.gov.in/sg/district/states).

---

## API Overview

All routes are prefixed with `/api`.

### Public (no authentication)
| Method | Path | Description |
|---|---|---|
| GET | `/health` | Backend and database health check |
| GET | `/auth/facilities` | List active facilities for the registration form |
| POST | `/auth/register` | Create a facility manager account |
| POST | `/auth/login` | Authenticate and receive a JWT |
| POST | `/auth/password-reset/request` | Request a recovery OTP by email |
| POST | `/auth/password-reset/resend` | Resend an OTP after the cooldown |
| POST | `/auth/password-reset/verify` | Verify OTP and receive short-lived reset authorization |
| POST | `/auth/password-reset/confirm` | Set a new password with verified reset authorization |

### Authenticated
| Method | Path | Description |
|---|---|---|
| GET | `/auth/me` | Current user identity |
| GET/PUT | `/profile` | View and update profile |
| POST | `/profile/password` | Change password |
| GET/POST/PUT/DELETE | `/facilities` | Facility management |
| GET/POST/PUT/DELETE | `/medicines` | Medicine catalogue |
| GET/POST/PUT/DELETE | `/inventory` | Inventory batch management |
| GET | `/inventory/batches` | All batches with facility and medicine detail |
| GET | `/predictions` | On-demand stockout forecasts |
| POST | `/predictions/generate` | Persist forecast results |
| GET | `/expiry` | Expiry analysis sorted FEFO |
| GET/POST | `/redistribution` | Redistribution proposals and generate |
| POST | `/redistribution/:id/approve` | Approve a redistribution (admin only) |
| GET/POST | `/procurement` | Procurement recommendations |
| GET | `/transfer-requests` | Transfer lifecycle history |
| POST | `/transfers/:id/dispatch` | Record dispatch |
| POST | `/transfers/:id/receive` | Record receipt |
| POST | `/transfers/:id/complete` | Complete transfer |
| GET | `/dashboard/overview` | Dashboard summary statistics |
| GET | `/dashboard/inventory-trends` | 14-day consumption vs forecast chart |
| GET | `/reports` | Filterable operational reports |
| GET | `/notifications` | System notifications |
| GET | `/intelligence/locations/states` | India states (requires geography migration) |
| GET | `/intelligence/summary` | Facility intelligence with regional metrics |
| GET | `/intelligence/facilities/:id` | Per-facility medicine intelligence detail |
| GET/POST/PUT | `/users` | User management (admin only) |

---

## Testing

```bash
# Run backend tests
cd server && npm test

# Run frontend type check
cd frontend && npx tsc --noEmit
```

The backend test suite uses `node --test` with `mongodb-memory-server` for an isolated test database.

---

## Troubleshooting

| Problem | Cause | Fix |
|---|---|---|
| `localhost:5173` refuses connection | Frontend dev server not running | Run `npm run dev` from the project root |
| `Cannot connect to the API` error in browser | Backend not running | Check `npm run dev` output for `[server]` errors |
| `MONGODB_URI is required` on startup | Missing `.env` file | Copy `server/.env.example` to `server/.env` and fill in values |
| `JWT_SECRET must contain at least 32 characters` | Placeholder not replaced | Generate a secret: `node -e "require('crypto').randomBytes(48).toString('base64url')|Write-Host"` |
| Login returns 429 | Rate limiter triggered by repeated attempts | Wait 15 minutes or restart the backend server |
| `No active facilities` on register | Facilities not seeded | Run `npm run seed` after configuring credentials in `.env` |
| Map shows no markers | Facilities have no coordinates or geography not loaded | Add latitude/longitude to facilities; run `npm run migrate:geography --prefix server` |

---

## Current Limitations

- Password recovery requires Resend credentials and a verified sender domain; no OTP or reset link is printed to the API console.
- Run `npm run migrate:geography --prefix server` once to load state/UT and district reference data. Facility records still need verified addresses/coordinates and explicit city/district assignments before they appear in those filtered results.
- Demo facilities are seeded with coordinates near Maharashtra (latitude ~20°N, longitude ~73°E) — not in Delhi. They appear on the map at their actual seeded coordinates.
- Charting and interactive-map code are loaded on demand: Recharts is downloaded when a chart-bearing screen opens, and Leaflet is downloaded only on India Intelligence. The first visit to either feature can show a brief loading placeholder while its chunk loads; map tiles are fetched separately from the configured tile provider.

### Frontend loading and performance

The login and other non-chart screens no longer eagerly load Recharts or Leaflet. This reduces initial JavaScript work; it does not change API latency, database performance, or third-party map-tile availability. For a local production-build size report, run:

```bash
npm run build --prefix frontend
```

In the verified local build, the initial JavaScript entry is 424.06 KB (121.54 KB gzip), down from about 1.19 MB (345.31 KB gzip) before code splitting. The chart chunk is 469.21 KB (131.24 KB gzip) and the interactive-map chunk is 154.44 KB (45.41 KB gzip); those feature chunks load only when needed. Development-server timings are not production benchmarks.

---

## Production Deployment

### Backend — Render.com

A `render.yaml` is included at the project root. Connect the GitHub repository to Render and set these environment variables in the Render dashboard:

| Variable | Value |
|---|---|
| `MONGODB_URI` | Your MongoDB Atlas connection string |
| `JWT_SECRET` | Generated random string (≥ 32 characters) |
| `CORS_ORIGINS` | Your Vercel frontend URL, e.g. `https://aushadyn.vercel.app` |
| `FRONTEND_URL` | Same as CORS_ORIGINS |
| `NODE_ENV` | `production` |
| `EMAIL_PROVIDER` | `resend` |
| `RESEND_API_KEY` | Private Resend API key (set as a secret) |
| `EMAIL_FROM` | AUSHADYN sender address on the verified domain |

### Frontend — Vercel

A `frontend/vercel.json` is included. In the Vercel dashboard, set:

| Variable | Value |
|---|---|
| `VITE_API_URL` | Your Render backend URL + `/api`, e.g. `https://aushadyn-api.onrender.com/api` |

### Database — MongoDB Atlas

Create a free M0 cluster at [cloud.mongodb.com](https://cloud.mongodb.com). Add the connection string to Render as `MONGODB_URI`. Run the seed script once against Atlas using a local `.env` file pointing at Atlas.

---

## Data Disclaimers

- All facilities, medicines, inventory records and consumption figures in the demonstration dataset are **simulated** for showcase purposes only.
- Satellite and OpenStreetMap tile data is used for map display only. Satellite imagery is not live; neither basemap represents real medicine stock, hospital capacity or supply availability.
- No real patient records, clinical data or government supply data is used or stored.
- Stockout predictions and redistribution proposals are decision-support tools — they require human review before any operational action is taken.

---

## Security Notes

- `server/.env` is excluded from Git by `.gitignore`. Never commit it.
- JWT secrets must be at least 32 characters. The server refuses to start with a missing or short secret.
- Passwords are hashed with bcrypt at cost factor 12.
- All API endpoints that return user-scoped data enforce facility ownership on the server side — frontend filtering alone is never trusted.
- Rate limiting is applied to all authentication endpoints (10 requests per 15-minute window per IP).
- The `SEED_CONFIRM=YES` environment variable is required to run the seed script in a production environment.

---

*AUSHADYN — Demonstration environment. No real patient or clinical data.*
