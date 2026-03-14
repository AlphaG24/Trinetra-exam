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
- admin upload handling for `PDF`, `PNG`, `JPG`, and full folders
- manual question and answer entry by the admin
- content-based document ingestion for uploaded PDFs and images
- Gemini-powered extraction for uploaded PDFs and images when a Gemini key is configured
- OpenAI-powered extraction when an OpenAI key is configured
- structured parsing fallback for question papers and answer keys when OpenAI is unavailable
- admin review and correction for parsed tests before students attempt them

## Stack

- `Next.js 15.5.12`
- `React 19`
- `TypeScript`
- PostgreSQL via `DATABASE_URL` for deployment, with SQLite fallback for local development
- server-side uploaded asset storage in `data/uploads/`
- `pdf-parse` for PDF text extraction
- `tesseract.js` for OCR on stored images
- Gemini Generate Content API for multimodal document extraction when enabled
- OpenAI Responses API for multimodal document extraction when enabled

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

Then optionally set your real `GEMINI_API_KEY` or `OPENAI_API_KEY` in `.env.local`. Gemini is tried first when both are present.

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
- uploaded assets are ingested during test creation
- extracted text previews, confidence, role detection method, and failure status are persisted with the test record
- Gemini extraction is attempted first when `GEMINI_API_KEY` or `GOOGLE_API_KEY` is configured
- OpenAI extraction is attempted next when `OPENAI_API_KEY` is configured
- if the model call is unavailable or fails, the system falls back to OCR plus heuristic parsing automatically
- parsed tests can be opened in review mode, corrected, and saved back to the datastore

### Student

- subject-filtered tests are loaded from `/api/student/tests`
- attempts are submitted to `/api/attempts`
- attempt history is loaded from `/api/attempts`
- results are scored on the server and saved to the datastore
- Google sign-in is supported through `/api/auth/google`

## Ingestion And Parsing Behavior

### With Gemini or OpenAI enabled

- PDFs and images are sent to Gemini first when a Gemini key is configured
- if Gemini is not configured, the app can use the OpenAI Responses API instead
- the model tries to identify question papers, answer keys, hints, topics, question types, options, marks, and answers automatically
- the model returns structured JSON that is normalized into stored `MCQ`, `MSQ`, and `NAT` questions

### Fallback path

- PDFs are parsed for text using `pdf-parse`
- images are OCR-processed using `tesseract.js`
- extracted content is used to reclassify assets as question papers, answer keys, or hint/solution files
- numbered question blocks are parsed into structured `MCQ`, `MSQ`, or `NAT` records
- answer-key lines are matched back to parsed question numbers

## Current Limitation

Gemini or OpenAI extraction is much stronger than the local parser, but still not perfect.

That means:

- very large upload bundles may be trimmed before being sent to the model
- poor scans, handwritten pages, diagrams, and extremely inconsistent formatting can still require admin review
- answer inference is only as reliable as the uploaded source material
- fallback parsing is still heuristic when OpenAI is disabled or unavailable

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
