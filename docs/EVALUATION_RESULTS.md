# Evaluation Results

All results below were measured directly on branch `fix/production-authentication-and-demo` after the final edits.

## 1. Automated Backend Suite (`pytest`)

Command:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests -v
```

- **Result:** **35 passed, 0 failed** (`17.41s`)
- **Coverage across suites:**
  - `tests/test_approvals_and_security.py`: Tamper detection (`SHA-256` mismatch abort), end-to-end approval flow via API (`2 passed`)
  - `tests/test_auth_and_isolation.py`: Registration, login, cross-tenant lead isolation (`2 passed`)
  - `tests/test_crm_and_tools.py`: Unknown tool allowlist rejection, Pydantic argument validation failure, contact duplicate matching (`3 passed`)
  - `tests/test_crm_operations.py`: Manual lead, task, note persistence, runnable-skill filtering (`2 passed`)
  - `tests/test_demo_seed.py`: Idempotent seeding of 100 synthetic leads (+ 30 docs, 20 workflows, 15 approvals, 100 audit events), 25/page CRM pagination across 101 total leads, dashboard metric parity, non-admin 403 block, isolated guest demo session + expansion, and safe demo-only reset preserving real leads (`2 passed`)
  - `tests/test_production_auth_and_db.py`: Registration email normalization, `409` duplicate email, `422` validation, `401` invalid password/expired JWT, `403` disabled account, auth without AI credentials, simultaneous guest demo isolation, Postgres URL normalization, `503` production guardrails, cold-start initialization without lifespan, idempotent seeding, and `alembic upgrade head` (`8 passed`)
  - `tests/test_gemini_provider.py`: Google Gemini SDK initialization, missing key validation, live health/text/structured output checks against local `.env` (`5 passed`)
  - `tests/test_property_intake_workflow.py`: End-to-end PDF upload, workflow steps, approval, CRM persistence, audit log (`1 passed`)
  - `tests/test_providers.py`: `ChatCompletionsProvider` HTTPS validation, mocked NVIDIA NIM health & structured output, Nebius response-model mismatch rejection, `DeterministicProvider` labeled-field extraction, unconfigured NVIDIA reporting (`5 passed`)
  - `tests/test_security_and_receipts.py`: Empty DB metrics (`0`s), `.txt` intake + Proof of Execution receipt + `/receipt/verify`, prompt-injection risk flagging + workflow cancellation, expired approval & unauthorized agent role rejection, cross-tenant extraction review block (`5 passed`)

## 2. Frontend Verification (`tsc`, `eslint`, `next build`)

- `npx.cmd tsc --noEmit`: **Passed (0 errors)**
- `npm.cmd run lint`: **Passed (0 errors, 0 warnings)**
- `npm.cmd run build` (Next.js `15.5.29`): **Passed** — compiled in `8.7s`, generated all 13 routes (`/`, `/workspace`, `/documents`, `/crm`, `/approvals`, `/automations`, `/skills`, `/audit`, `/settings`, `/_not-found`, `/icon.svg`).

## 3. Browser End-to-End QA (`frontend/tests/browser.mjs`)

Executed against local Next.js production server (`npm.cmd start` on `http://localhost:3000`) backed by FastAPI (`AI_PROVIDER=deterministic`) and disposable QA SQLite DB:

- **Browser:** Chromium `158.0.8127.107`
- **Verified E2E Flows:**
  - Account registration (`Juniper Property Group`), live `/api/ready` banner (`Backend ready (sqlite)`), and Overview load
  - `.txt` inquiry upload (`Mira-Patel.txt`), Property Intake execution (`paused_for_approval`), refresh persistence on `/workspace?workflow=...`, `Approve & execute`, CRM lead read-back (`mira.patel@example.com`), and server-side receipt verification (`verified: true`, `hash_matches: true`, `approval_verified: true`, `database_verified: true`, `audit_event_count: 3`)
  - Second inquiry (`Noah-Chen.txt`) `Reject action` verification confirming no CRM lead was created
  - 45 page/viewport checks across 9 routes at widths `360px`, `768px`, `1024px`, `1440px`, `1920px`: **0 horizontal overflows (`scrollWidth === width`)**, **0 HTTP >= 400 responses**, **0 console/runtime errors**
  - Synthetic 100-lead dataset load via `/settings`, `DEMO DATA` banner & `101` total leads verification on `/`, `Showing 1–25 of 101 leads` & `Showing 26–50 of 101 leads` pagination on `/crm`, and safe demo-only reset preserving `Mira Patel`
  - `Sign out` back to the redesigned two-column sign-in console (`auth-signin.png`) followed by one-click `Launch Judge Demo` (`POST /api/demo/session`) entering an isolated tenant with `DEMO DATA — SYNTHETIC RECORDS`.

## 4. Evidence Artifacts

- [`docs/evidence/browser.json`](evidence/browser.json)
- [`docs/evidence/auth-signin.png`](evidence/auth-signin.png)
- [`docs/evidence/overview-1440.png`](evidence/overview-1440.png)
- [`docs/evidence/overview-demo-100.png`](evidence/overview-demo-100.png)
- [`docs/evidence/approval-review.png`](evidence/approval-review.png)
- [`docs/evidence/completed-workflow.png`](evidence/completed-workflow.png)
- [`docs/evidence/crm-demo-100.png`](evidence/crm-demo-100.png)
- [`docs/evidence/overview-360.png`](evidence/overview-360.png)

## 5. Remaining Limitations & Blocked External Verifications

- **NVIDIA NIM / Nebius Live Inference:** Unverified locally because `NVIDIA_API_KEY` and `NEBIUS_API_KEY` are not configured in the workspace `.env`. Adapters are unit-tested via mocked HTTP transport only.
- **Hosted Vercel Deployment & Live Managed Postgres:** Vercel CLI has no authenticated session on this host (`vercel.cmd` auth token missing), and no live `.vercel.app` URL or hosted `DATABASE_URL` is available in the local environment. Live Vercel redeployment, Vercel Runtime Logs inspection, and end-to-end tests against a live remote PostgreSQL instance must be run after setting the production environment variables in Vercel and deploying the pushed branch.
- **Cloud Production Deployment:** Local QA verified SQLite + local disk uploads. Live Vercel Multi-Services deployment requires configuring managed PostgreSQL (`DATABASE_URL=postgresql+asyncpg://...`), durable object storage, `APP_SECRET_KEY`, and inference keys in Vercel project environment variables.
