# Trinetra Exam Engine

Trinetra Exam Engine is a Next.js full-stack application with:

- separate `Admin` and `Student` portals
- server-backed test storage and attempt history
- admin session cookie login
- subject-based test discovery and search
- `MCQ`, `MSQ`, and `NAT` exam modes
- GATE-style timer, full-screen exam mode, and secure violation tracking
- enhanced question palette with counters, section tabs, and quick actions
- scientific calculator with gate-style layout
- server-side scoring with negative marking for MCQ
- mandatory registration and feedback flow
- manual question builder plus JSON import for LIVE EXAMS
- LIVE EXAM sync, bulk delete, and exam scheduling

## Stack

- `Next.js 15.5.12` + `React 19` + `TypeScript`
- Supabase PostgreSQL (LIVE EXAM storage) + local SQLite fallback for dev
- `@supabase/supabase-js` for client + admin data access
- `pg` (PostgreSQL) for server-side pooling and persistence
- `mathjs` for the GATE-style scientific calculator
- `KaTeX` for math/LaTeX rendering in questions
- `xlsx` for admin export to Excel
- `pdf-parse` + `tesseract.js` present for optional document ingestion (currently disabled)
- Cookie-based sessions
- Render deployment via `render.yaml`

## Project Structure

- `app/`: routes, pages, and API handlers
- `components/`: admin and student client components
- `lib/`: shared types, seed data, scoring logic, persistence helpers, upload storage helpers, and ingestion helpers
- `data/trinetra.sqlite`: local fallback datastore when `DATABASE_URL` is not set
- `data/uploads/`: stored admin-uploaded files
- `supabase/`: schema SQL and live exam data migrations
- `.env.example`: sample environment configuration
- `render.yaml`: Render blueprint for web service + PostgreSQL

## Architecture at a Glance

```mermaid
flowchart LR
  subgraph Clients
    S[Student Portal]
    A[Admin Portal]
  end

  S -->|Exam, autosave, submit| APP[Next.js App + API Routes]
  A -->|Manage tests, LIVE EXAM, exports| APP

  APP -->|Supabase Client| SB[(Supabase Postgres)]
  APP -->|pg pool| PG[(Postgres via DATABASE_URL)]
  APP -->|Fallback| SQ[(Local SQLite)]

  APP -->|Email| RS[Resend API]
```

Notes:
- If `DATABASE_URL` is set, the app uses Postgres (Supabase) via `pg`.
- Without `DATABASE_URL`, the app falls back to local SQLite for development.

## Run Locally

1. Install dependencies

```bash
npm install
```

2. Configure environment variables

```bash
copy .env.example .env.local
```

For Render or any hosted deployment, set `TRINETRA_ADMIN_EMAIL`, `TRINETRA_ADMIN_PASSWORD`, and `TRINETRA_ADMIN_NAME`, plus Supabase keys.

Required Supabase env vars:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_KEY`

Optional:
- `GOOGLE_CLIENT_ID`
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID`
- `RESEND_API_KEY` (email support)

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

## What Is Server-Backed Already

### Admin

- login is checked through `/api/admin/login`
- an admin session cookie is issued on successful login
- uploaded files are stored on disk through `/api/admin/assets`
- test creation is handled by `/api/admin/tests`
- tests are created using the manual question builder or JSON import
- LIVE EXAM sync creates exams in Supabase
- LIVE EXAM delete removes dependent sessions, responses, and results

### Student

- subject-filtered tests are loaded from `/api/student/tests`
- attempts are submitted to `/api/attempts`
- attempt history is loaded from `/api/attempts`
- results are scored on the server and saved to the datastore
- Google sign-in is supported through `/api/auth/google` (optional)
- LIVE EXAMs are delivered via `/exam/[id]`

## LIVE EXAM Features

- JSON import creates LIVE EXAMs directly in Supabase
- Managed tests can be selected and synced to LIVE EXAM
- Scheduled start time supported (`scheduled_start_at`)
- Exam security: fullscreen enforcement, tab/app switch detection, violation logging
- Auto-submit after multiple violations (default: 2)
- Auto-save every 30 seconds with offline/local cache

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
  - `TRINETRA_ADMIN_EMAIL`
  - `TRINETRA_ADMIN_PASSWORD`
  - `TRINETRA_ADMIN_NAME`
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_KEY`
  - `RESEND_API_KEY` (optional)

If Supabase env vars are present, LIVE EXAM uses Supabase PostgreSQL. Without them, the app falls back to local SQLite for development.

Additional deployment hardening already included:

- `middleware.ts` rate-limits auth, upload, purchase, and attempt routes
- `/api/health` is available for Render health checks
- upload validation limits file type, file size, and batch size
- security headers are configured in `next.config.mjs`

## Supabase Schema Update

If you enabled scheduling, ensure the column exists:

```sql
ALTER TABLE public.exams
ADD COLUMN IF NOT EXISTS scheduled_start_at TIMESTAMPTZ NULL;
```
