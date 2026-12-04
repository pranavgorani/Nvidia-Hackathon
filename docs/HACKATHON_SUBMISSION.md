# DocuFlow AI Agent OS

**Inspiration.** A property inquiry can arrive as an unstructured document. Moving it into a CRM requires decisions about ownership, duplicate records and what information the source actually supports.

**What it does.** DocuFlow prepares a specific CRM operation from a document and pauses for human review. Approval applies the operation and records the fields read back from the database. Rejection closes the proposal.

**How it works.** A Next.js console calls FastAPI. The backend uses SQLAlchemy, document parsers, typed model adapters, tenant-scoped CRM tools, approval records and canonical SHA-256 receipts. The reproducible judge demonstration uses a labeled synthetic inquiry and a local deterministic parser.

**Engineering challenge.** Approval, the CRM change, persisted verification and historical proof have to agree even when requests fail or arrive more than once. A provider name in configuration also has to be distinguished from an observed inference response.

**What we learned.** A visually complete timeline is insufficient evidence of execution. A database read, a verifiable receipt and an independently repeatable test make the workflow inspectable.

**Next steps.** Verify a live Nemotron model with an authorized provider account and qualify persistent hosting before a hosted demo. Consult the [evaluation results](EVALUATION_RESULTS.md) for measured outcomes and remaining limitations.

Prepared as local draft copy. Event eligibility and external submission are unverified.