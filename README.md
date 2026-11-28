# NextGen Buildathon 2 — Event Check-In & Meal Verification App

A production-ready web app for hackathon check-in and meal verification using Google Sheets as the database.

---

## Assumptions

- Tailwind CSS v4 is configured via `@import "tailwindcss";` in `app/globals.css` with `@tailwindcss/postcss`.
- `jsbarcode` and `qrcode` are loaded dynamically on the client; a minimal global TypeScript declaration for the browser `BarcodeDetector` API is included in `types/barcode-detector.d.ts`.
- `next.config.mjs` enables `output: 'standalone'` for single-container Docker deployment.
- In `SHEETS_BACKEND=mock`, the seeded `Data` tab creates 20 demo teams (76 participants: teams 5, 10, 15, and 20 have 3 members; all others have 4) with 0-based team index secrets `TEAMNAME + (40 + index)`, so Team 1 ("Cosmic") has secret `COSMIC40` and `P-0001` is `Aarav Sharma` (`aarav.sharma@gmail.com`).
- `ORGANIZER_PIN` validation warns when missing or `< 4` chars (6+ digits recommended in production).

---

## Quick Start (Local Demo)

```bash
# Install dependencies
npm install

# Start with mock backend (PowerShell / Bash)
SHEETS_BACKEND=mock ORGANIZER_PIN=1234 JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") BARCODE_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))") npm run dev
```

**Demo login:** `NG01` / `aarav.sharma@gmail.com` / `COSMIC40`  
**Organizer PIN:** `1234` (or whatever `ORGANIZER_PIN` you set)

---

## Deployment Steps

### 1. Google Cloud Setup

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Create a project and enable the **Google Sheets API** (APIs & Services → Library)
3. Create a Service Account (IAM & Admin → Service Accounts)
4. Create a JSON key for the service account
5. Copy `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
6. Copy `private_key` → `GOOGLE_PRIVATE_KEY` (keep the `\n` characters)

### 2. Google Sheet Setup

1. Create a new Google Spreadsheet
2. Create a `Data` tab with these headers in row 1 (or use the wide-format converter below):  
   `Domain ID | Participant ID | Team Name | Team Member Name | Role | Gmail ID | Team Secret Code`
3. Fill in participant rows starting at row 2
   - **Using a 1-team-per-row registration export?** (`Domain ID`, `TEAM NAME`, `TEAM LEADER'S NAME`, `LEADER'S EMAIL`, `TEAM MEMBER 2..4`, phones, colleges): paste it into `Raw Data` (or `Data`), install [`Code.gs`](./Code.gs) via **Extensions → Apps Script**, and click **Event Controls → Convert Wide Registration (1 Team/Row) to Data Tab**. It automatically expands teams into participant rows, assigns `P-0001` IDs, generates `Team Secret Code`s, and keeps phone/college columns on `Data`. Alternatively, if you add a `Team Secret Code` column directly to the wide `Data` sheet, the app also reads wide format natively.
4. Share the sheet with `GOOGLE_SERVICE_ACCOUNT_EMAIL` as **Editor**
5. Copy the sheet ID from the URL → `GOOGLE_SHEET_ID`
6. The other 4 tabs (`Auth`, `Check-in Status`, `Breaks`, `Food Status`) are created and laid out automatically on first boot

### 3. Deploy to Render

1. Push your repo to GitHub (`.env` is gitignored — never commit secrets)
2. Create a **New Web Service** on [Render](https://render.com)
3. Select **Docker** as the runtime
4. Set **Instances = 1** (critical — see §4 below)
5. Choose a **Starter** plan (paid, not free — free instances sleep and waking takes ~1 minute)
6. Set all environment variables from `.env.example`
7. Set Health Check Path to `/api/health`
8. Deploy

### 4. Why One Instance Only (and why not Vercel/Netlify serverless)

Correctness depends on a single in-memory store that serializes writes. With 2+ instances:
- Two organizers scanning the same participant across two instances could redeem the same meal twice
- Google Sheets API traffic multiplies across instances and hits the 60 req/min limit
- Do **NOT** deploy to Vercel, Netlify, or any serverless functions platform

### 5. HTTPS Requirement

Browsers only allow camera access (`getUserMedia`) on HTTPS (or `localhost`). Render, Railway, and Google Cloud Run provide HTTPS automatically.

### 6. Event-Day Checklist

- [ ] Open `/api/health` and confirm `ready: true` and `configErrors: []`
- [ ] Run a test scan with a demo participant, then clear their `✓` and `YES` cells in the sheet
- [ ] Set the `Breaks` tab cells to `1`/`0` as meal breaks start and end, and allow ~8 s for the change to reach scanners
- [ ] Keep the hosting dashboard open
- [ ] Remind entry-desk organizers to select **Check-in only** mode if a meal break is active during check-in

---

## Architecture

```
Browser ──HTTP──► Next.js server (ONE process)
                     │
                     ├── Store (in RAM, single source of truth)
                     │     • every login/scan reads & mutates RAM synchronously → instant, no races
                     │
                     ├── Refresh loop (every SHEET_REFRESH_MS = 8000 ms)
                     │     • ONE values.batchGet reading all 5 tabs → ~8 reads/min total
                     │
                     └── Flush loop (every SHEET_FLUSH_MS = 1200 ms)
                           • ONE values.batchUpdate with ALL queued cell writes → ≤50 writes/min total
```

---

## Google Sheet Contract

> **⚠ WARNING:** During the event, **edit cell values only**. Do NOT insert, delete, sort, or reorder rows in `Auth`, `Check-in Status`, or `Food Status`. The app caches row positions.

| Tab | Owner | Purpose |
|---|---|---|
| `Data` | Organizer | Registration data (app only reads) |
| `Auth` | App | Issued passes and deterministic HMAC barcodes |
| `Check-in Status` | App | Pre-populated attendance tracker |
| `Breaks` | Organizer | Active meal break switch (`1`/`0`, horizontal or vertical) |
| `Food Status` | App | Meal matrix (7-row team blocks + 1 blank spacer row) |

---

## Running Acceptance Tests

```bash
# Terminal 1 (start server in mock mode):
SHEETS_BACKEND=mock ORGANIZER_PIN=123456 JWT_SECRET=test-secret-32-chars-padding-pad BARCODE_SECRET=test-barcode-secret-32-chars-pad npm run dev

# Terminal 2 (run full automated suite):
ORGANIZER_PIN=123456 node scripts/loadtest.mjs http://localhost:3000
```

---

## Code.gs (Optional Apps Script Helper)

See [`Code.gs`](./Code.gs) in the repository root. Paste its contents into **Extensions → Apps Script** in your Google Sheet to get an **Event Controls** menu for initializing `Data` headers, toggling breaks, and clearing individual participant meals.
