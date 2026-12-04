# DocuFlow AI Agent OS — Architecture & Deployment

## Overview

DocuFlow AI Agent OS converts unstructured real estate inquiry documents into verified CRM operations gated by human approval.

```text
Next.js 15 Console (frontend)
   │  /api/* proxy or Vercel Services rewrite
   ▼
FastAPI Backend (backend/app/main.py)
   ├── Auth & RBAC Middleware (JWT + X-Organization-Id tenant isolation)
   ├── Document Intelligence (PDF via pypdf, UTF-8 TXT/CSV, signature validation)
   ├── AI Provider Abstraction (nvidia_nim, nebius, google_gemini, deterministic)
   ├── Property Intake Orchestrator (durable WorkflowExecution + WorkflowStep checkpoints)
   ├── Human Approval Engine (SHA-256 payload & binding hash, compare-and-set execution)
   ├── CRM Service (atomic writes + database read-back verification)
   ├── Proof of Execution (canonical SHA-256 ExecutionReceipt + /receipt/verify)
   └── Audit Trail (append-only AuditEvent records with correlation IDs)
```

## AI Provider Abstraction

- `backend/app/providers/base.py`: Provider-neutral `BaseAIProvider` contract (`generate_response`, `generate_structured_response`, `execute_agent_turn`, `stream_response`, `provider_health`).
- `backend/app/providers/chat_completions.py`: OpenAI-compatible HTTPS adapter shared by NVIDIA NIM and Nebius Token Factory with strict HTTPS URL checks, timeouts, bounded retries, JSON Schema validation, and response-model verification.
- `backend/app/providers/gemini.py`: Official `google-genai` SDK adapter with automatic function calling disabled (`AutomaticFunctionCallingConfig(disable=True)`).
- `backend/app/providers/deterministic.py`: Offline labeled-field inquiry parser for reproducible local QA and demonstrations.

## Execution & Approval Lifecycle

1. **Upload & Validation:** `StorageService` checks extension, declared MIME type, magic-byte file signature, size ceiling, and UTF-8 validity for text/CSV.
2. **Extraction & Citations:** `DocumentIntelligenceService` extracts raw text, captures structured inquiry fields alongside source snippets/page numbers/confidence heuristics, and records `_provider` provenance.
3. **Orchestration & Risk Checks:** `PropertyIntakeAgent` enforces extraction completeness, scans document text for suspicious prompt-injection directives (`detect_risk_flags`), deduplicates against existing tenant CRM records, and proposes a typed `create_lead` or `update_lead` operation.
4. **Approval Gate:** `ApprovalService` hashes the canonical payload (`SHA-256`), creates a `binding_hash` audit event, sets `WorkflowExecution.status = "paused_for_approval"`, and pauses.
5. **Compare-and-Set Execution & Receipt:** On `Approve & execute`, an atomic SQL `UPDATE ... WHERE status = 'pending' AND expires_at > now` prevents replay/races. After database write and `session.refresh(lead)` field-by-field verification, `ExecutionReceipt` is written in the same commit transaction.

## Deployment & Persistence Notes

- **Vercel Multi-Services (`vercel.json`):** Declares `backend` (`root: "backend"`, `framework: "fastapi"`) and `frontend` (`root: "frontend"`, `framework: "nextjs"`, internal binding `BACKEND_URL`), with explicit rewrites for `/api/(.*)`, `/health`, `/docs`, and `/openapi.json`.
- **Database Migrations & URL Normalization:** Alembic migrations reside under `backend/alembic/` (`alembic upgrade head`). `normalize_database_url()` automatically rewrites `postgres://` and `postgresql://` URLs (including Neon/Supabase `sslmode` parameters) to `postgresql+asyncpg://` with `NullPool` on Vercel serverless and connection pooling on persistent servers.
- **Production Persistence Requirements:** Local development uses SQLite (`sqlite+aiosqlite:///./docuflow.db`). In `APP_ENV=production` (`VERCEL_ENV=production`), SQLite fallback is disabled; missing `DATABASE_URL` or `APP_SECRET_KEY` returns a controlled HTTP `503` on `/api/ready` and auth endpoints rather than crashing with HTTP `500`. Production uploads should use durable object storage (`S3`/`R2`/Vercel Blob) rather than ephemeral `/tmp` storage.
- **Direct Dashboard Access & Sandbox Fallback:** `ConsoleShell.tsx` opens `/` directly into the NVIDIA Arctic Intelligence Light Theme (`#FAFCF9` default, optional Dark/System persisted) dashboard and transparently initializes an isolated `POST /api/demo/session` guest workspace (expanding lazily to 100 synthetic leads + 30 docs + 20 workflows + 15 approvals + 100 audit events + contacts + properties + tasks). Optional user account sign-in/registration lives in `/settings#account`. When the live backend or database is unavailable (`503`/offline), the UI transitions smoothly into an explicitly labeled `LOCAL SANDBOX MODE` backed by browser deterministic workflows (`frontend/src/lib/sandbox.ts`), never blocking navigation behind a login wall.
- **3D Spatial Intelligence & Grounded AI Modules (`frontend/src/components/three/`, `backend/app/api/intelligence.py`):** Dynamically loaded WebGL Three.js visualizations (`NeuralCore`, `WorkflowUniverse`) pair with SVG fallbacks (`low` quality, WebGL error, or reduced-motion). Grounded endpoints expose tenant-scoped Knowledge Graph entities, parameterized NL Analytics, non-mutating Digital Twin before/after impact previews, Security Sentinel telemetry, Model Arena config checks, and read-only Copilot assistance.
