# DocuFlow AI Agent OS — Engineering Tasks & Verification Checklist

## P0 — Core Reliability & Security
- [x] Preserve `main` branch and work cleanly on `feature/docuflow-nextgen-agent-os`
- [x] Fix `backend/app/skills/property_intake.py` syntax/duplication bugs & add risk flagging
- [x] Support `.txt`/`.csv` extraction, `_provider` provenance, and tenant-isolated review in `DocumentIntelligenceService`
- [x] Add `GET /api/agent/workflows/{id}/receipt`, `/receipt/verify`, `/cancel`, and workflow approval/receipt details
- [x] Repair `GET /api/dashboard/metrics` with single-pass tenant-scoped SQL aggregations & empty-DB handling
- [x] Implement provider adapters (`nvidia_nim`, `nebius`, `google_gemini`, `deterministic`) without fabricating live connectivity
- [x] Add backend tests for providers, receipts, replay/expiry/RBAC/tamper, cross-tenant review, prompt injection (26/26 passed)

## P1 — Console UX, 100-Record Demo System & End-to-End Flow
- [x] Implement idempotent `demo_seed.py` & protected `/api/demo/seed` + `/api/demo/reset` (100 leads, 30 docs, 20 simulated runs, 15 approvals, 100 audit events)
- [x] Add paginated CRM (`/api/crm/leads/paged`) & Audit (`/api/audit/logs/paged`) endpoints + CSV/JSON exports
- [x] Upgrade all 9 Next.js pages (`Overview`, `Workspace`, `Documents`, `CRM`, `Approvals`, `Workflow History`, `Skills`, `Audit`, `Settings`)
- [x] Verify `tsc --noEmit` (0 errors) and `eslint` (0 errors, 0 warnings)
- [x] Verify Next.js production build (`next build` — 13/13 routes compiled cleanly)
- [x] Execute Playwright browser E2E verification (`frontend/tests/browser.mjs` — 45 page/viewport checks + approval/rejection/receipt + 100-lead pagination/reset)
- [x] Capture evidence screenshots (`docs/evidence/`) and fix label button contrast in `Documents`
- [x] Update `docs/EVALUATION_RESULTS.md` with measured checks and commit checkpoint

## P2 — Production Auth, Postgres/Alembic & Isolated Judge Demo (`fix/production-authentication-and-demo`)
- [x] Eliminate serverless cold-start HTTP 500s (`no such table`, ephemeral dev key reset, import-time Settings crash)
- [x] Add `asyncpg` Postgres URL normalization, strict production guardrails (`503` vs silent SQLite), and Alembic baseline (`0001_initial_schema`)
- [x] Migrate password hashing from `passlib` to direct `bcrypt>=4.1.2` (`bcrypt 5.1.0`)
- [x] Add `GET /health`, `GET /api/health`, `GET /api/ready`, sliding-window auth/demo rate limits, and isolated `POST /api/demo/session`
- [x] Redesign two-column auth UI (`Backend ready` check, password toggle, `Confirm password`, `Launch Judge Demo`) and fix `next.config.mjs` Vercel rewrite
- [x] Verify all 35 `pytest` checks, `tsc`, `eslint`, `next build` (`13` routes), and full Playwright E2E (`browser.mjs`)

## P3 — Direct Dashboard Access, Auto Guest Workspace & Sandbox Mode (`feat/direct-dashboard-auto-guest`)
- [x] Remove login landing screen from `/` and render full dashboard layout immediately (`ConsoleShell.tsx`, `Header.tsx`)
- [x] Auto-establish isolated guest sessions on mount + background-expand to 100 leads, 30 docs, 20 workflows, 15 approvals, 100 audit events, contacts, properties, and follow-up tasks
- [x] Add `is_demo` migration `0002_property_task_demo_flag` for `crm_properties` and `crm_tasks`
- [x] Build deterministic local browser sandbox fallback (`frontend/src/lib/sandbox.ts`) with explicit UI labeling when live backend is `503`/offline
- [x] Add optional Sign-in / Create account panel in `/settings#account`, skeleton loaders (`ConsoleUI.tsx`), and Contacts/Properties/Follow-up Tasks tabs in `/crm`
- [x] Verify 35 `pytest` tests, `alembic upgrade head`, `tsc`, `eslint`, `next build`, and updated Playwright E2E (`browser.mjs`)

## P4 — NVIDIA Arctic Intelligence Light Theme & 3D Neural Edition (`feature/docuflow-neural-intelligence-3d`)
- [x] Implement centralized Arctic Light theme CSS variables (`#FAFCF9`/`#F5F8F4`/`#FFFFFF`/`#76B900`/`#B4EF45`/`#17231C`), `Inter` + `Space Grotesk` + `JetBrains Mono` fonts, and persisted Light/Dark/System theme switching
- [x] Redesign collapsible sage-white `Sidebar` & command `Header` with Global Search (`Ctrl+K`), Global AI Copilot (`Ctrl+J`), Voice Commander (Web Speech API + fallback), and Notifications popover
- [x] Build SSR-safe Three.js `NeuralCore` & `WorkflowUniverse` (`next/dynamic`) plus `DocumentPipeline` and `KnowledgeGraph3D` with WebGL fallback, quality scaling (`low`/`balanced`/`ultra`), and reduced-motion support
- [x] Add tenant-scoped `/api/intelligence/*` APIs (Knowledge Graph, parameterized NL Analytics, Digital Twin non-mutating preview, Security Sentinel, Model Arena, read-only Copilot) + matching browser sandbox parity
- [x] Redesign Overview Command Center, 3-panel Workspace + Digital Twin, Document Intelligence Studio, CRM predictive heuristic, Approval comparisons, Model Arena, Audit/Security Explorer, and Settings
- [x] Verify 37 `pytest` checks, `tsc`, `eslint`, `next build`, and 45 viewport/theme/3D/E2E Playwright checks with zero console/HTTP/overflow errors
