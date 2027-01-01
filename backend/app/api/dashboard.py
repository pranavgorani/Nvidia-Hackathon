import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, and_

from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.core.rate_limit import ai_rate_limiter
from app.db.models import (
    Lead,
    Document,
    Property,
    WorkflowExecution,
    ApprovalRequest,
    AuditEvent,
    ExecutionReceipt,
)
from app.providers.factory import check_provider, provider_status

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("/metrics")
async def get_dashboard_metrics(
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    org_id = member.organization_id
    try:
        # Lead aggregates in one grouped query
        lead_group_rows = (
            await db.execute(
                select(Lead.status, Lead.is_demo, func.count(Lead.id))
                .where(Lead.organization_id == org_id)
                .group_by(Lead.status, Lead.is_demo)
            )
        ).all()

        total_leads = 0
        demo_leads = 0
        real_leads = 0
        status_breakdown: dict[str, int] = {}
        for status_val, is_demo_val, count in lead_group_rows:
            status_key = status_val or "new"
            status_breakdown[status_key] = status_breakdown.get(status_key, 0) + count
            total_leads += count
            if is_demo_val:
                demo_leads += count
            else:
                real_leads += count

        new_inquiries = status_breakdown.get("new", 0)
        qualified_leads = status_breakdown.get("qualified", 0)

        active_properties = (
            await db.scalar(
                select(func.count(Property.id)).where(
                    and_(Property.organization_id == org_id, Property.status == "active")
                )
            )
            or 0
        )

        # Document aggregates in one grouped query
        doc_rows = (
            await db.execute(
                select(Document.processing_status, Document.is_demo, func.count(Document.id))
                .where(Document.organization_id == org_id)
                .group_by(Document.processing_status, Document.is_demo)
            )
        ).all()
        total_documents = 0
        documents_processed = 0
        demo_docs = 0
        real_docs = 0
        for proc_status, is_demo_val, count in doc_rows:
            total_documents += count
            if proc_status in ("completed", "review_required"):
                documents_processed += count
            if is_demo_val:
                demo_docs += count
            else:
                real_docs += count

        # Workflow aggregates in one grouped query
        wf_rows = (
            await db.execute(
                select(WorkflowExecution.status, func.count(WorkflowExecution.id))
                .where(WorkflowExecution.organization_id == org_id)
                .group_by(WorkflowExecution.status)
            )
        ).all()
        wf_by_status = {st: cnt for st, cnt in wf_rows}
        agent_runs = sum(wf_by_status.values())
        workflows_running = wf_by_status.get("running", 0)
        completed_workflows = wf_by_status.get("completed", 0)
        failed_workflows = wf_by_status.get("failed", 0)
        paused_workflows = wf_by_status.get("paused_for_approval", 0)

        pending_approvals = (
            await db.scalar(
                select(func.count(ApprovalRequest.id)).where(
                    and_(ApprovalRequest.organization_id == org_id, ApprovalRequest.status == "pending")
                )
            )
            or 0
        )

        verified_operations = (
            await db.scalar(
                select(func.count(ExecutionReceipt.workflow_id)).where(
                    ExecutionReceipt.organization_id == org_id
                )
            )
            or 0
        )

        recent_events = (
            await db.execute(
                select(AuditEvent)
                .where(AuditEvent.organization_id == org_id)
                .order_by(AuditEvent.timestamp.desc())
                .limit(10)
            )
        ).scalars().all()

        recent_leads = (
            await db.execute(
                select(Lead)
                .where(Lead.organization_id == org_id)
                .order_by(Lead.created_at.desc())
                .limit(6)
            )
        ).scalars().all()

        recent_workflows = (
            await db.execute(
                select(WorkflowExecution)
                .where(WorkflowExecution.organization_id == org_id)
                .order_by(WorkflowExecution.created_at.desc())
                .limit(6)
            )
        ).scalars().all()

        has_demo_records = (demo_leads + demo_docs) > 0
        all_demo_records = has_demo_records and (real_leads == 0 and real_docs == 0)

        return {
            "success": True,
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "metrics": {
                "total_leads": total_leads,
                "new_inquiries": new_inquiries,
                "new_leads": new_inquiries,
                "qualified_leads": qualified_leads,
                "active_properties": active_properties,
                "total_documents": total_documents,
                "documents_processed": documents_processed,
                "workflows_running": workflows_running,
                "paused_workflows": paused_workflows,
                "pending_approvals": pending_approvals,
                "completed_workflows": completed_workflows,
                "failed_workflows": failed_workflows,
                "agent_runs": agent_runs,
                "verified_operations": verified_operations,
            },
            "lead_status_breakdown": status_breakdown,
            "recent_leads": recent_leads,
            "recent_workflows": recent_workflows,
            "recent_activities": recent_events,
            "demo_summary": {
                "demo_leads": demo_leads,
                "real_leads": real_leads,
                "has_demo_records": has_demo_records,
                "all_demo_records": all_demo_records,
            },
            "ai_provider": provider_status(),
        }
    except Exception as exc:
        logger.error("Dashboard metrics query failed for org=%s: %s", org_id, type(exc).__name__)
        raise HTTPException(
            status_code=500,
            detail="Dashboard metrics are temporarily unavailable.",
        ) from exc


@router.post("/provider/check")
async def probe_provider(member: CurrentMemberContext = Depends(require_role(["owner", "admin", "manager"]))):
    ai_rate_limiter.check(f"provider_check:{member.organization_id}")
    return await check_provider()
