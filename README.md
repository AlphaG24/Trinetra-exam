# Trinetra Exam Engine

Trinetra Exam Engine is a Next.js full-stack application with:

- separate `Admin` and `Student` portals
- server-backed test storage and attempt history
- admin session cookie login
- subject-based test discovery and search
- `MCQ`, `MSQ`, and `NAT` exam modes
- timer, question palette, mark for review, save and next, clear response, manual submit, and auto submit
- scientific calculator
- GATE-style marking with negative marks where configured
- topic-wise AI-style result analysis
- manual question and answer entry by the admin (manual-only mode)
- admin review and correction workflow before students attempt them

## Stack

- `Next.js 15.5.12`
- `React 19`
- `TypeScript`
- PostgreSQL via `DATABASE_URL` for deployment, with SQLite fallback for local development
- cookie-based sessions
- Render deployment via `render.yaml`

## Project Structure

- `app/`: routes, pages, and API handlers
- `components/`: admin and student client components
- `lib/`: shared types, seed data, scoring logic, persistence helpers, upload storage helpers, and ingestion helpers
- `data/trinetra.sqlite`: local fallback datastore when `DATABASE_URL` is not set
- `data/uploads/`: stored admin-uploaded files
- `.env.example`: sample environment configuration
- `render.yaml`: Render blueprint for web service + PostgreSQL

## Run Locally

1. Install dependencies

```bash
npm install
```

2. Configure environment variables

```bash
copy .env.example .env.local
```

For Render or any hosted deployment, set `DATABASE_URL`, `TRINETRA_ADMIN_EMAIL`, `TRINETRA_ADMIN_PASSWORD`, and `TRINETRA_ADMIN_NAME`.

> **Razorpay payments:** To activate Razorpay checkout during student purchases, also set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` in `.env.local`.
>
> **Google sign-in:** Set both `GOOGLE_CLIENT_ID` and `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.

3. Start the development server

```bash
npm run dev
```

4. Open:

- `http://localhost:3000/`
- `http://localhost:3000/student`
- `http://localhost:3000/admin`

## Admin Bootstrap

The first admin account is created from:

- `TRINETRA_ADMIN_EMAIL`
- `TRINETRA_ADMIN_PASSWORD`
- `TRINETRA_ADMIN_NAME`

## Verified

```bash
npm run build
```

`npm install` finishes with `0 vulnerabilities`.

## What Is Server-Backed Already

### Admin

- login is checked through `/api/admin/login`
- an admin session cookie is issued on successful login
- uploaded files are stored on disk through `/api/admin/assets`
- test creation is handled by `/api/admin/tests`
- tests are created using the manual question builder (automatic parsing is disabled)

### Student

- subject-filtered tests are loaded from `/api/student/tests`
- attempts are submitted to `/api/attempts`
- attempt history is loaded from `/api/attempts`
- results are scored on the server and saved to the datastore
- Google sign-in is supported through `/api/auth/google`

## Manual-Only Mode

Automatic PDF/PNG parsing is currently disabled. Admins create tests by entering questions in the manual question builder and can still edit them in review mode later.

## Notes

If you want automatic parsing again later, it can be reintroduced as an optional admin feature behind a toggle.

## Render Deployment

Recommended settings:

- Build command: `npm run build`
- Start command: `npm start`
- Environment: Node.js
- Required env vars:
  - `DATABASE_URL`
  - `TRINETRA_ADMIN_EMAIL`
  - `TRINETRA_ADMIN_PASSWORD`
  - `TRINETRA_ADMIN_NAME`
  - `GOOGLE_CLIENT_ID`
  - `NEXT_PUBLIC_GOOGLE_CLIENT_ID`

If `DATABASE_URL` is present, the app uses PostgreSQL automatically. Without it, the app falls back to local SQLite for development.

Additional deployment hardening already included:

- `middleware.ts` rate-limits auth, upload, purchase, and attempt routes
- `/api/health` is available for Render health checks
- upload validation limits file type, file size, and batch size
- security headers are configured in `next.config.mjs`
