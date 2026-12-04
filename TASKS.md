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
