# Feature Matrix

Classification of capabilities in `feature/docuflow-nextgen-agent-os` against verified code and test evidence.

| Capability | Status | Verification Evidence & Notes |
| --- | --- | --- |
| Authentication & Org Isolation | Working | JWT auth, password hashing, `X-Organization-Id` membership enforcement (`tests/test_auth_and_isolation.py`). |
| Multi-Provider Abstraction (`nvidia_nim`, `nebius`, `google_gemini`, `deterministic`) | Working (Live NVIDIA unverified) | Adapters implemented (`providers/chat_completions.py`, `gemini.py`, `deterministic.py`). NVIDIA/Nebius tested via mocked HTTP transport (`tests/test_providers.py`); live NVIDIA/Nebius inference is **unverified** without credentials. Live Gemini verified when network/API key available (`tests/test_gemini_provider.py`). |
| Document Upload & Intelligence | Working | Validates PDF, PNG, JPEG, TXT, CSV magic bytes & UTF-8; extracts text & citations; tenant-scoped extraction review (`tests/test_security_and_receipts.py`). Image OCR via vision fallback requires live multimodal provider. |
| Property Intake Agent Workflow | Working | Multi-step durable `WorkflowExecution`/`WorkflowStep`, deduplication, prompt-injection flagging, pause-for-approval, cancellation (`tests/test_property_intake_workflow.py`, `tests/test_security_and_receipts.py`). |
| Human Approval & Trust Center | Working | Role check (Manager/Admin/Owner), SHA-256 payload + binding hash, expiry, compare-and-set anti-replay, atomic DB write + read-back verification (`tests/test_approvals_and_security.py`, `tests/test_security_and_receipts.py`). |
| Proof of Execution Receipt & Verification | Working | `GET /api/agent/workflows/{id}/receipt` and `/verify` recompute canonical hash, verify approval & DB lead fields (`tests/test_security_and_receipts.py`). |
| Dashboard Overview & Metrics | Working | Real SQL aggregates (`GROUP BY` / `COUNT`), empty state handling, retry error boundary, `DEMO DATA` banner, live provider probe (`tests/test_security_and_receipts.py`, `tests/test_demo_seed.py`). |
| CRM Intelligence & Pagination | Working | Search, status/priority/dataset filters, sorting, `10/25/50/100` pagination, Kanban toggle, notes/activities, formula-safe CSV export (`tests/test_demo_seed.py`, `tests/test_crm_operations.py`). |
| Safe Synthetic Demo Seeding (up to 100 leads) | Working | Idempotent UUIDv5 seeder (`POST /api/demo/seed`, CLI `app.services.demo_seed`), up to 100 leads, 30 docs, 20 simulated runs, 15 approvals, 100 audit events, safe reset (`POST /api/demo/reset`) (`tests/test_demo_seed.py`). |
| Audit Trail Explorer | Working | Paginated filters (`outcome`, `search`, `action_type`), correlation IDs, JSON/CSV export (`api/audit.py`). |
| Skills Registry | Working (1 runnable skill) | Lists runnable skills enforced by backend allowlist (`property_intake_agent`, `tests/test_crm_operations.py`). |
| Background Cron / Scheduled Automations | Not implemented (Labeled) | UI explicitly reports manual/API execution only; fake "Enabled"/"Ready" trigger badges were removed. |
| RAG Vector Knowledge Base & React Flow Builder | Not implemented | Proposed in broader vision; omitted from production navigation rather than shipped as mockups. |
| External Deployment (Vercel + Managed DB) | Partially configured | `vercel.json` and entrypoints configured; live cloud deployment with managed PostgreSQL & object storage not yet provisioned. |
