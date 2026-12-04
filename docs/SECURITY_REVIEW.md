# Security Review

## Security Controls Implemented

1. **Authentication & Session Handling**
   - JWT bearer tokens signed with `APP_SECRET_KEY` (HS256); passwords hashed with bcrypt (`passlib`).
   - Production configuration validator (`backend/app/core/config.py`) rejects weak or placeholder `APP_SECRET_KEY`, wildcard `ALLOWED_ORIGINS`, or `deterministic` provider in `APP_ENV=production`.
   - Frontend stores tokens in `sessionStorage` and clears legacy `localStorage` tokens on mount (`ConsoleShell.tsx`).

2. **Strict Tenant Isolation & RBAC**
   - Every tenant query scopes by `member.organization_id` resolved from `OrganizationMember`.
   - `review_extraction` in `DocumentIntelligenceService` now enforces `organization_id` and restricts editable fields to `EDITABLE_EXTRACTION_FIELDS`, closing mass-assignment and cross-tenant overwrite vectors (`test_cross_tenant_extraction_review_blocked`).
   - Approvals require `owner`, `admin`, or `manager` role (`test_expired_approval_and_unauthorized_role_blocked`).
   - Demo seed/reset endpoints require `owner` or `admin` role and are disabled when `APP_ENV=production` unless `ALLOW_DEMO_SEED=true`.

3. **AI & Agent Governance (Untrusted Input Defense)**
   - Automatic function calling is disabled (`AutomaticFunctionCallingConfig(disable=True)`).
   - Model tool proposals are validated against `Skill.allowed_tools_json`, Pydantic schemas, and `ToolRegistry.execute_tool` (which blocks direct write execution by model tools).
   - `PropertyIntakeAgent` scans untrusted document text (`detect_risk_flags`) for prompt-injection patterns and elevates `risk_category = "high"`, while deterministically enforcing human approval (`test_prompt_injection_flagging_and_workflow_cancel`).

4. **Approval Integrity & Anti-Replay**
   - `ApprovalRequest.payload_hash` (canonical SHA-256) and `binding_hash` in `AuditEvent` detect database payload tampering (`test_approval_tamper_detection`).
   - `decide_approval` performs an atomic compare-and-set `UPDATE ... WHERE status='pending' AND expires_at > now` so concurrent approvals and replays fail safely (`test_txt_intake_receipt_verification_and_rejection`).
   - Approved CRM changes execute inside the same transaction as `refresh()` read-back verification and `ExecutionReceipt` creation.

5. **File Upload & Export Hardening**
   - `StorageService` enforces filename sanitization, extension allowlist (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.txt`, `.csv`), declared MIME consistency, magic-byte header verification, `MAX_UPLOAD_SIZE_MB` size limit, and UTF-8 validation without null bytes.
   - CRM CSV export prefixes leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`) with `'` to mitigate spreadsheet formula injection.

6. **Secret Hygiene**
   - All API keys (`NVIDIA_API_KEY`, `NEBIUS_API_KEY`, `GEMINI_API_KEY`) remain strictly server-side; zero `NEXT_PUBLIC_*` secret variables exist.
   - `AuditService` redacts keys containing `token`, `key`, `password`, or `secret`.
   - `.env` and `.env.*` (except `*.env.example`) are excluded in `.gitignore`. Note: `.env.example` previously carried no active secrets on commit, and any test keys present only in local ignored `.env` files remain untracked.
