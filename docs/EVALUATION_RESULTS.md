# Evaluation Results

All results below were measured directly on branch `feature/docuflow-neural-intelligence-3d` after the final edits.

## 1. Automated Backend Suite (`pytest`)

Command:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest tests -v
```

- **Result:** **37 passed, 0 failed** (`37.13s`)
- **Migration Check:** `alembic upgrade head` verified cleanly through `0002_property_task_demo_flag`.
- **Coverage across suites:**
  - `tests/test_approvals_and_security.py`: Tamper detection (`SHA-256` mismatch abort), end-to-end approval flow via API (`2 passed`)
  - `tests/test_auth_and_isolation.py`: Registration, login, cross-tenant lead isolation (`2 passed`)
  - `tests/test_crm_and_tools.py`: Unknown tool allowlist rejection, Pydantic argument validation failure, contact duplicate matching (`3 passed`)
  - `tests/test_crm_operations.py`: Manual lead, task, note persistence, runnable-skill filtering (`2 passed`)
  - `tests/test_demo_seed.py`: Idempotent seeding of 100 synthetic leads (+ 30 docs, 20 workflows, 15 approvals, 100 audit events), 25/page CRM pagination across 101 total leads, dashboard metric parity, non-admin 403 block, isolated guest demo session + expansion, and safe demo-only reset preserving real leads (`2 passed`)
  - `tests/test_intelligence_api.py`: Tenant-scoped Knowledge Graph (`document`/`workflow`/`approval`/`lead`), parameterized NL Analytics query, non-mutating Digital Twin preview, Security Sentinel events, Model catalog, Copilot summary, and cross-tenant graph isolation (`2 passed`)
  - `tests/test_production_auth_and_db.py`: Registration email normalization, `409` duplicate email, `422` validation, `401` invalid password/expired JWT, `403` disabled account, auth without AI credentials, simultaneous guest demo isolation, Postgres URL normalization, `503` production guardrails, cold-start initialization without lifespan, idempotent seeding, and `alembic upgrade head` (`8 passed`)
  - `tests/test_gemini_provider.py`: Google Gemini SDK initialization, missing key validation, live health/text/structured output checks against local `.env` (`5 passed`)
  - `tests/test_property_intake_workflow.py`: End-to-end PDF upload, workflow steps, approval, CRM persistence, audit log (`1 passed`)
  - `tests/test_providers.py`: `ChatCompletionsProvider` HTTPS validation, mocked NVIDIA NIM health & structured output, Nebius response-model mismatch rejection, `DeterministicProvider` labeled-field extraction, unconfigured NVIDIA reporting (`5 passed`)
  - `tests/test_security_and_receipts.py`: Empty DB metrics (`0`s), `.txt` intake + Proof of Execution receipt + `/receipt/verify`, prompt-injection risk flagging + workflow cancellation, expired approval & unauthorized agent role rejection, cross-tenant extraction review block (`5 passed`)

## 2. Frontend Verification (`tsc`, `eslint`, `next build`)

- `npx.cmd tsc --noEmit`: **Passed (0 errors)**
- `npm.cmd run lint`: **Passed (0 errors, 0 warnings)**
- `npm.cmd run build` (Next.js `15.5.29`): **Passed** — compiled in `3.9s`, generated all 13 routes (`/`, `/workspace`, `/documents`, `/crm`, `/approvals`, `/automations`, `/skills`, `/audit`, `/settings`, `/_not-found`, `/icon.svg`).

## 3. Browser End-to-End QA (`frontend/tests/browser.mjs`)

Executed against local Next.js production server (`npm.cmd start` on `http://localhost:3000`) backed by FastAPI (`AI_PROVIDER=deterministic`) and disposable QA SQLite DB:

- **Browser:** Chromium `158.0.8127.107`
- **Verified E2E Flows:**
  - Fresh browser context opens `/` directly into the NVIDIA Arctic Intelligence Light Theme (`data-theme="light"`, `#FAFCF9`) Overview dashboard (`Intelligence into Action.` + dynamic Three.js `NeuralCore`) with zero login screen or manual demo gate, automatically establishes an isolated guest session (`POST /api/demo/session`), and lazily expands to `100` synthetic CRM leads (`DEMO DATA — SYNTHETIC RECORDS`).
  - Reloading `/` preserves the exact same `organization_id`; a second fresh browser context receives a distinct isolated guest `organization_id`.
  - `/crm` verifies 100-lead pagination (`Showing 1–25 of 100 leads` -> `Showing 26–50 of 100 leads`) alongside `Contacts Directory (50)`, `Property Inventory (12)`, and `Follow-up Tasks (25)` tabs.
  - Optional account registration in `/settings#account` (`Juniper Property Group`), `.txt` inquiry upload (`Mira-Patel.txt`), Property Intake execution (`paused_for_approval`), non-mutating **Digital Twin** simulation preview (`mutated: false`), `Approve & execute`, CRM lead read-back (`mira.patel@example.com`), and server-side receipt verification (`verified: true`, `hash_matches: true`, `approval_verified: true`, `database_verified: true`, `audit_event_count: 3`).
  - Second inquiry (`Noah-Chen.txt`) `Reject action` verification confirming no CRM lead was created.
  - Interactive **Knowledge Graph**, **Security Sentinel** (`/audit`), **Global AI Copilot** drawer, and **Theme persistence** (`Light` default -> `Dark` across reload -> `Light`) verified live.
  - 45 page/viewport checks across 9 routes at widths `360px`, `768px`, `1024px`, `1440px`, `1920px`: **0 horizontal overflows (`scrollWidth === width`)**, **0 HTTP >= 400 responses**, **0 console/runtime errors**.
  - Demo seed/reset preserving `Mira Patel` + `Sign out to guest workspace` cleanly rotating back to an `Isolated Guest` session without any login gate.
  - Explicitly labeled `LOCAL SANDBOX MODE` fallback verified when `/api/ready` returns HTTP `503`.

## 4. Evidence Artifacts

- [`docs/evidence/browser.json`](evidence/browser.json)
- [`docs/evidence/overview-1440.png`](evidence/overview-1440.png)
- [`docs/evidence/overview-demo-100.png`](evidence/overview-demo-100.png)
- [`docs/evidence/approval-review.png`](evidence/approval-review.png)
- [`docs/evidence/completed-workflow.png`](evidence/completed-workflow.png)
- [`docs/evidence/crm-demo-100.png`](evidence/crm-demo-100.png)
- [`docs/evidence/overview-360.png`](evidence/overview-360.png)

## 5. Remaining Limitations & Blocked External Verifications

- **NVIDIA NIM / Nebius Live Inference:** Unverified locally because `NVIDIA_API_KEY` and `NEBIUS_API_KEY` are not configured in the workspace `.env`. Adapters are unit-tested via mocked HTTP transport only.
- **Hosted Vercel Deployment & Live Managed Postgres:** Vercel plugin (`vercel-plugin`) and `vercel.cmd` CLI have no active authenticated session on this host, and no live `.vercel.app` URL or hosted `DATABASE_URL` is configured locally. Setting production `APP_SECRET_KEY` / `DATABASE_URL` in Vercel, running `alembic upgrade head` against hosted PostgreSQL, redeploying, and verifying the live `.vercel.app` URL require Vercel authentication first.
