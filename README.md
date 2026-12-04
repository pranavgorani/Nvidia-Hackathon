# DocuFlow AI Agent OS

From Documents to Verified Decisions. From Intelligence to Action.

DocuFlow turns property inquiries into reviewable CRM changes. A reviewer can inspect extracted fields, decide whether a proposed write should run, open the resulting lead and download a server-generated execution receipt. This independent SaaS2Agent PS 2 project uses Next.js, FastAPI and SQLAlchemy.

![DocuFlow console with synthetic QA data](docs/evidence/overview-1440.png)

## Run locally

Use Python 3.11+, uv, Node.js 22.9+ and npm. Start each service in its own terminal from the repository root. The following commands use PowerShell.

```powershell
cd backend
uv sync --frozen --extra dev
$env:APP_ENV = "development"
$env:AI_PROVIDER = "deterministic"
uv run --frozen uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
cd frontend
npm.cmd ci
npm.cmd run build
npm.cmd start
```

Open the [console](http://localhost:3000), create a local organization, and follow the [three-minute walkthrough](docs/DEMO_SCRIPT.md). The local provider parses labeled synthetic inquiries. It performs no remote inference. The API contract is available in [Swagger UI](http://127.0.0.1:8000/docs).

For live inference choose the provider and model on the backend. See the [environment template](.env.example) and [provider verification notes](docs/NVIDIA_INTEGRATION.md). Keep credentials in a local ignored environment file or a deployment secret store.

## Review

- [Engineering results and screenshots](docs/EVALUATION_RESULTS.md)
- [Feature coverage](docs/FEATURE_MATRIX.md)
- [Repository audit](docs/REPOSITORY_AUDIT.md)
- [Architecture and deployment](docs/ARCHITECTURE.md)
- [Security review](docs/SECURITY_REVIEW.md)
- [Test and review checklist](TASKS.md)