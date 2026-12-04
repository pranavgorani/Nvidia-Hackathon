import argparse
import asyncio
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import compute_payload_hash
from app.db.init_db import init_models, seed_data
from app.db.models import (
    ApprovalRequest,
    AuditEvent,
    Contact,
    Document,
    DocumentExtraction,
    Lead,
    Organization,
    Property,
    Task,
    WorkflowExecution,
    WorkflowStep,
)

logger = logging.getLogger(__name__)

FIRST_NAMES = [
    "Aarav", "Ananya", "Vivaan", "Diya", "Aditya", "Ishaan", "Kavya", "Rohan", "Meera", "Arjun",
    "Neha", "Siddharth", "Pooja", "Kabir", "Riya", "Vikram", "Tanvi", "Karan", "Nisha", "Dev",
]
LAST_NAMES = [
    "Sharma", "Verma", "Patel", "Nair", "Kulkarni", "Reddy", "Iyer", "Desai", "Mehta", "Joshi",
    "Bhatia", "Malhotra", "Kapoor", "Rao", "Chopra", "Banerjee", "Menon", "Gupta", "Bose", "Sinha",
]
CITIES = [
    "Pune", "Bengaluru", "Mumbai", "Hyderabad", "Gurugram",
    "Noida", "Chennai", "Ahmedabad", "Kochi", "Jaipur",
]
PROPERTY_TYPES = [
    "2 BHK Apartment",
    "3 BHK Apartment",
    "Luxury Villa",
    "Penthouse",
    "Commercial Office",
    "Residential Plot",
]
LEAD_SOURCES = ["Website", "Document Intake", "Referral", "Partner Portal", "Walk-in"]
LEAD_STATUSES = [
    "new",
    "contacted",
    "qualified",
    "site_visit_scheduled",
    "negotiation",
    "won",
    "lost",
]
PRIORITIES = ["low", "medium", "high", "urgent"]
BUDGET_BANDS = [
    (4_500_000, 6_500_000, "₹45L - ₹65L"),
    (6_500_000, 9_500_000, "₹65L - ₹95L"),
    (9_500_000, 14_000_000, "₹95L - ₹1.4Cr"),
    (14_000_000, 22_000_000, "₹1.4Cr - ₹2.2Cr"),
    (22_000_000, 38_000_000, "₹2.2Cr - ₹3.8Cr"),
]


def _demo_uuid(organization_id: str, kind: str, index: int) -> str:
    return str(uuid.uuid5(uuid.NAMESPACE_DNS, f"docuflow-demo:{organization_id}:{kind}:{index:04d}"))


async def seed_demo_dataset(
    session: AsyncSession,
    organization_id: str,
    actor_id: Optional[str] = None,
    count: int = 100,
) -> Dict[str, Any]:
    """
    Idempotently seeds up to `count` (max 100) synthetic demo leads and related records
    into a single tenant organization. Never modifies or deletes real customer data.
    """
    if count < 0 or count > 100:
        raise ValueError("Demo sample count must be between 0 and 100.")

    now = datetime.now(timezone.utc)

    existing_lead_ids = set(
        (
            await session.scalars(
                select(Lead.id).where(Lead.organization_id == organization_id, Lead.is_demo.is_(True))
            )
        ).all()
    )
    existing_contact_ids = set(
        (
            await session.scalars(
                select(Contact.id).where(Contact.organization_id == organization_id, Contact.is_demo.is_(True))
            )
        ).all()
    )
    existing_doc_ids = set(
        (
            await session.scalars(
                select(Document.id).where(Document.organization_id == organization_id, Document.is_demo.is_(True))
            )
        ).all()
    )
    existing_wf_ids = set(
        (
            await session.scalars(
                select(WorkflowExecution.id).where(
                    WorkflowExecution.organization_id == organization_id, WorkflowExecution.is_demo.is_(True)
                )
            )
        ).all()
    )
    existing_appr_ids = set(
        (
            await session.scalars(
                select(ApprovalRequest.id).where(
                    ApprovalRequest.organization_id == organization_id, ApprovalRequest.is_demo.is_(True)
                )
            )
        ).all()
    )
    existing_audit_ids = set(
        (
            await session.scalars(
                select(AuditEvent.id).where(
                    AuditEvent.organization_id == organization_id, AuditEvent.is_demo.is_(True)
                )
            )
        ).all()
    )
    existing_property_ids = set(
        (
            await session.scalars(
                select(Property.id).where(Property.organization_id == organization_id, Property.is_demo.is_(True))
            )
        ).all()
    )
    existing_task_ids = set(
        (
            await session.scalars(
                select(Task.id).where(Task.organization_id == organization_id, Task.is_demo.is_(True))
            )
        ).all()
    )

    created_counts = {
        "leads": 0,
        "contacts": 0,
        "properties": 0,
        "tasks": 0,
        "documents": 0,
        "workflows": 0,
        "approvals": 0,
        "audit_events": 0,
    }

    lead_ids: list[str] = []
    for i in range(1, count + 1):
        first = FIRST_NAMES[(i - 1) % len(FIRST_NAMES)]
        last = LAST_NAMES[((i - 1) // len(FIRST_NAMES)) % len(LAST_NAMES)]
        city = CITIES[(i - 1) % len(CITIES)]
        prop_type = PROPERTY_TYPES[(i - 1) % len(PROPERTY_TYPES)]
        source = LEAD_SOURCES[(i - 1) % len(LEAD_SOURCES)]
        status = LEAD_STATUSES[(i - 1) % len(LEAD_STATUSES)]
        priority = PRIORITIES[(i * 3) % len(PRIORITIES)]
        min_b, max_b, budget_text = BUDGET_BANDS[(i - 1) % len(BUDGET_BANDS)]
        ts = now - timedelta(days=(count - i) % 30, hours=i % 24)
        email = f"demo.lead{i:03d}@example.com"
        phone = f"+91-90000-{i:05d}"

        contact_id = _demo_uuid(organization_id, "contact", i)
        if contact_id not in existing_contact_ids:
            session.add(
                Contact(
                    id=contact_id,
                    organization_id=organization_id,
                    first_name=first,
                    last_name=last,
                    email=email,
                    phone=phone,
                    company=f"{city} Synthetic Realty Demo",
                    is_demo=True,
                    created_at=ts,
                    updated_at=ts,
                )
            )
            created_counts["contacts"] += 1

        lead_id = _demo_uuid(organization_id, "lead", i)
        lead_ids.append(lead_id)
        if lead_id not in existing_lead_ids:
            session.add(
                Lead(
                    id=lead_id,
                    organization_id=organization_id,
                    contact_id=contact_id,
                    contact_name=f"{first} {last}",
                    email=email,
                    phone=phone,
                    source=source,
                    preferred_location=city,
                    budget_range=budget_text,
                    min_budget=float(min_b),
                    max_budget=float(max_b),
                    bedrooms=2 + (i % 3),
                    property_type=prop_type,
                    property_requirements=f"DEMO SYNTHETIC LEAD {i:03d}: Interested in {prop_type} in {city}.",
                    status=status,
                    priority=priority,
                    is_demo=True,
                    created_at=ts,
                    updated_at=ts,
                )
            )
            created_counts["leads"] += 1

    doc_target = min(30, round(count * 0.30)) if count > 0 else 0
    doc_ids: list[str] = []
    for i in range(1, doc_target + 1):
        doc_id = _demo_uuid(organization_id, "doc", i)
        doc_ids.append(doc_id)
        city = CITIES[(i - 1) % len(CITIES)]
        prop_type = PROPERTY_TYPES[(i - 1) % len(PROPERTY_TYPES)]
        first = FIRST_NAMES[(i - 1) % len(FIRST_NAMES)]
        last = LAST_NAMES[((i - 1) // len(FIRST_NAMES)) % len(LAST_NAMES)]
        ts = now - timedelta(days=i % 20, hours=i % 12)
        if doc_id not in existing_doc_ids:
            proc_status = "review_required" if i % 5 == 0 else "completed"
            session.add(
                Document(
                    id=doc_id,
                    organization_id=organization_id,
                    uploaded_by_id=actor_id,
                    filename=f"demo_inquiry_{i:03d}.txt",
                    original_name=f"Demo_Inquiry_{i:03d}_{city}.txt",
                    mime_type="text/plain",
                    file_size=0,
                    storage_path="demo://no-source-file",
                    processing_status=proc_status,
                    raw_text="Demo record — no source file attached.",
                    is_demo=True,
                    created_at=ts,
                    updated_at=ts,
                )
            )
            session.add(
                DocumentExtraction(
                    id=_demo_uuid(organization_id, "extraction", i),
                    organization_id=organization_id,
                    document_id=doc_id,
                    customer_name=f"{first} {last}",
                    email=f"demo.lead{i:03d}@example.com",
                    phone=f"+91-90000-{i:05d}",
                    inquiry_source="Synthetic Demo Dataset",
                    preferred_location=city,
                    property_type=prop_type,
                    budget=BUDGET_BANDS[(i - 1) % len(BUDGET_BANDS)][2],
                    bedrooms=2 + (i % 3),
                    preference="Buy",
                    requirements=f"Demo record — no source file attached. Synthetic inquiry linked to demo.lead{i:03d}@example.com.",
                    field_metadata_json={
                        "_demo_simulated": True,
                        "_provider": {"name": "deterministic", "model": "synthetic-demo-dataset"},
                    },
                    review_status="pending" if proc_status == "review_required" else "reviewed",
                    created_at=ts,
                    updated_at=ts,
                )
            )
            created_counts["documents"] += 1

    wf_target = min(20, round(count * 0.20)) if count > 0 else 0
    wf_ids: list[str] = []
    for i in range(1, wf_target + 1):
        wf_id = _demo_uuid(organization_id, "workflow", i)
        wf_ids.append(wf_id)
        ts = now - timedelta(days=i % 14, hours=i % 10)
        wf_status = "paused_for_approval" if i <= 5 else ("failed" if i % 6 == 0 else "completed")
        if wf_id not in existing_wf_ids:
            doc_ref = doc_ids[(i - 1) % len(doc_ids)] if doc_ids else None
            session.add(
                WorkflowExecution(
                    id=wf_id,
                    organization_id=organization_id,
                    initiated_by_id=actor_id,
                    skill_id="property_intake_agent",
                    status=wf_status,
                    initial_instruction=f"[DEMO] Process synthetic inquiry #{i:03d} in {CITIES[(i - 1) % len(CITIES)]}.",
                    context_data_json={
                        "document_id": doc_ref,
                        "is_demo": True,
                        "simulated": True,
                        "note": "Simulated demo run — no real action executed.",
                        "provider_identity": {"name": "deterministic", "model": "synthetic-demo-dataset"},
                    },
                    final_summary="Simulated demo run — no real action executed.",
                    error_message="Simulated demo failure condition." if wf_status == "failed" else None,
                    is_demo=True,
                    created_at=ts,
                    updated_at=ts,
                )
            )
            session.add(
                WorkflowStep(
                    id=_demo_uuid(organization_id, "wfstep", i),
                    workflow_id=wf_id,
                    step_number=1,
                    step_type="plan",
                    status="failed" if wf_status == "failed" else "completed",
                    input_data_json={"simulated": True, "document_id": doc_ref},
                    output_data_json={"note": "Simulated demo run — no real action executed."},
                    created_at=ts,
                )
            )
            created_counts["workflows"] += 1

    appr_target = min(15, round(count * 0.15)) if count > 0 else 0
    for i in range(1, appr_target + 1):
        appr_id = _demo_uuid(organization_id, "approval", i)
        if appr_id not in existing_appr_ids and wf_ids:
            wf_id = wf_ids[(i - 1) % len(wf_ids)]
            ts = now - timedelta(days=i % 10)
            appr_status = "pending" if i <= 5 else ("rejected" if i % 4 == 0 else "completed")
            payload = {
                "contact_name": f"{FIRST_NAMES[(i - 1) % len(FIRST_NAMES)]} {LAST_NAMES[((i - 1) // len(FIRST_NAMES)) % len(LAST_NAMES)]}",
                "email": f"demo.lead{i:03d}@example.com",
                "preferred_location": CITIES[(i - 1) % len(CITIES)],
                "budget_range": BUDGET_BANDS[(i - 1) % len(BUDGET_BANDS)][2],
                "source": "Simulated Demo Dataset",
            }
            session.add(
                ApprovalRequest(
                    id=appr_id,
                    organization_id=organization_id,
                    workflow_id=wf_id,
                    requesting_user_id=actor_id,
                    target_resource_type="lead",
                    proposed_action="create_lead",
                    proposed_payload_json=payload,
                    payload_hash=compute_payload_hash(payload),
                    risk_category="medium",
                    status=appr_status,
                    approver_user_id=actor_id if appr_status != "pending" else None,
                    approver_notes="Simulated historical demo approval record.",
                    expires_at=now + timedelta(hours=24),
                    is_demo=True,
                    created_at=ts,
                    updated_at=ts,
                )
            )
            created_counts["approvals"] += 1

    audit_target = count
    for i in range(1, audit_target + 1):
        audit_id = _demo_uuid(organization_id, "audit", i)
        if audit_id not in existing_audit_ids:
            ts = now - timedelta(minutes=i * 35)
            lead_ref = lead_ids[(i - 1) % len(lead_ids)] if lead_ids else None
            wf_ref = wf_ids[(i - 1) % len(wf_ids)] if wf_ids else None
            session.add(
                AuditEvent(
                    id=audit_id,
                    organization_id=organization_id,
                    workflow_id=wf_ref,
                    actor_id=actor_id,
                    actor_email="demo.operator@example.com",
                    action_type=["demo_lead_seeded", "demo_document_indexed", "demo_workflow_simulated", "demo_approval_recorded"][(i - 1) % 4],
                    tool_name="demo_seed",
                    resource_type="lead",
                    resource_id=lead_ref,
                    outcome="paused" if i % 7 == 0 else "success",
                    details_json={
                        "is_demo": True,
                        "simulated": True,
                        "note": "Simulated historical demonstration event.",
                        "record_index": i,
                    },
                    correlation_id=wf_ref or _demo_uuid(organization_id, "corr", i),
                    is_demo=True,
                    timestamp=ts,
                )
            )
            created_counts["audit_events"] += 1

    prop_target = min(12, count) if count > 0 else 0
    for i in range(1, prop_target + 1):
        prop_id = _demo_uuid(organization_id, "property", i)
        if prop_id not in existing_property_ids:
            city = CITIES[(i - 1) % len(CITIES)]
            prop_type = PROPERTY_TYPES[(i - 1) % len(PROPERTY_TYPES)]
            min_b, max_b, _ = BUDGET_BANDS[(i - 1) % len(BUDGET_BANDS)]
            beds = 2 + (i % 3)
            session.add(
                Property(
                    id=prop_id,
                    organization_id=organization_id,
                    title=f"[DEMO] {city} Skyline {prop_type} #{i:02d}",
                    address=f"{100 + i * 7} Residency Boulevard, Sector {(i % 9) + 1}",
                    city=city,
                    state="India",
                    price=float(round((min_b + max_b) / 2)),
                    bedrooms=beds,
                    bathrooms=float(max(2, beds - 0.5)),
                    square_feet=1150 + i * 165,
                    property_type=prop_type,
                    status="sold" if i % 7 == 0 else ("pending" if i % 4 == 0 else "active"),
                    description=f"DEMO SYNTHETIC PROPERTY LISTING {i:02d} in {city}.",
                    is_demo=True,
                    created_at=now - timedelta(days=i % 15),
                )
            )
            created_counts["properties"] += 1

    task_target = min(25, count) if count > 0 else 0
    for i in range(1, task_target + 1):
        task_id = _demo_uuid(organization_id, "task", i)
        if task_id not in existing_task_ids and lead_ids:
            lead_ref = lead_ids[(i - 1) % len(lead_ids)]
            city = CITIES[(i - 1) % len(CITIES)]
            task_status = "completed" if i % 4 == 0 else "pending"
            session.add(
                Task(
                    id=task_id,
                    organization_id=organization_id,
                    lead_id=lead_ref,
                    title=f"[DEMO] Follow-up site visit & proposal ({city})",
                    description=f"Synthetic demo follow-up task #{i:02d} linked to demo lead.",
                    due_date=now + timedelta(days=(i % 5) + 1),
                    status=task_status,
                    priority=PRIORITIES[(i * 3) % len(PRIORITIES)],
                    assigned_to_id=actor_id,
                    is_demo=True,
                    created_at=now - timedelta(hours=i * 3),
                    updated_at=now - timedelta(hours=i * 2),
                )
            )
            created_counts["tasks"] += 1

    await session.commit()
    return {
        "organization_id": organization_id,
        "requested_lead_count": count,
        "created": created_counts,
        "totals": {
            "demo_leads": await session.scalar(
                select(func.count(Lead.id)).where(Lead.organization_id == organization_id, Lead.is_demo.is_(True))
            ) or 0,
            "demo_documents": await session.scalar(
                select(func.count(Document.id)).where(Document.organization_id == organization_id, Document.is_demo.is_(True))
            ) or 0,
            "demo_workflows": await session.scalar(
                select(func.count(WorkflowExecution.id)).where(
                    WorkflowExecution.organization_id == organization_id, WorkflowExecution.is_demo.is_(True)
                )
            ) or 0,
            "demo_approvals": await session.scalar(
                select(func.count(ApprovalRequest.id)).where(
                    ApprovalRequest.organization_id == organization_id, ApprovalRequest.is_demo.is_(True)
                )
            ) or 0,
            "demo_contacts": await session.scalar(
                select(func.count(Contact.id)).where(Contact.organization_id == organization_id, Contact.is_demo.is_(True))
            ) or 0,
            "demo_properties": await session.scalar(
                select(func.count(Property.id)).where(Property.organization_id == organization_id, Property.is_demo.is_(True))
            ) or 0,
            "demo_tasks": await session.scalar(
                select(func.count(Task.id)).where(Task.organization_id == organization_id, Task.is_demo.is_(True))
            ) or 0,
            "demo_audit_events": await session.scalar(
                select(func.count(AuditEvent.id)).where(
                    AuditEvent.organization_id == organization_id, AuditEvent.is_demo.is_(True)
                )
            ) or 0,
        },
    }


async def reset_demo_dataset(session: AsyncSession, organization_id: str) -> Dict[str, int]:
    """
    Removes ONLY records flagged with is_demo=True for the specified organization.
    Real customer records are never touched.
    """
    deleted = {}
    for model, key in (
        (AuditEvent, "audit_events"),
        (ApprovalRequest, "approvals"),
        (WorkflowExecution, "workflows"),
        (Document, "documents"),
        (Task, "tasks"),
        (Property, "properties"),
        (Lead, "leads"),
        (Contact, "contacts"),
    ):
        res = await session.execute(
            delete(model).where(model.organization_id == organization_id, model.is_demo.is_(True))
        )
        deleted[key] = res.rowcount or 0
    await session.commit()
    return deleted


async def _cli_main():
    parser = argparse.ArgumentParser(description="Seed isolated synthetic demo records for DocuFlow AI Agent OS.")
    parser.add_argument("--count", type=int, default=settings.DEMO_SAMPLE_COUNT, help="Number of demo leads (max 100).")
    parser.add_argument("--org-id", type=str, default=None, help="Existing organization ID to seed into.")
    parser.add_argument("--reset", action="store_true", help="Remove demo records from the target organization instead of seeding.")
    args = parser.parse_args()

    if settings.APP_ENV == "production" and not settings.ALLOW_DEMO_SEED:
        raise RuntimeError("Demo seeding is disabled in production unless ALLOW_DEMO_SEED=true.")

    await init_models()
    async with AsyncSessionLocal() as session:
        await seed_data(session)
        org_id = args.org_id
        if not org_id:
            demo_org = await session.scalar(select(Organization).where(Organization.slug == "docuflow-demo"))
            if not demo_org:
                demo_org = Organization(name="DocuFlow Demo Workspace", slug="docuflow-demo")
                session.add(demo_org)
                await session.flush()
                await session.commit()
            org_id = demo_org.id

        if args.reset:
            result = await reset_demo_dataset(session, org_id)
            print("Reset demo records:", result)
        else:
            result = await seed_demo_dataset(session, org_id, count=args.count)
            print("Seeded demo dataset:", result)


if __name__ == "__main__":
    asyncio.run(_cli_main())
