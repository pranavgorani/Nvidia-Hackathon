from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.db.models import ApprovalRequest, AuditEvent, Document, Lead, WorkflowExecution
from app.services.demo_seed import reset_demo_dataset, seed_demo_dataset

router = APIRouter(prefix="/api/demo", tags=["Demo Dataset"])
admin_member = require_role(["owner", "admin"])


class DemoSeedRequest(BaseModel):
    count: int = Field(default=settings.DEMO_SAMPLE_COUNT, ge=1, le=100)


@router.get("/status")
async def demo_status(
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    org_id = member.organization_id
    demo_leads = await db.scalar(
        select(func.count(Lead.id)).where(Lead.organization_id == org_id, Lead.is_demo.is_(True))
    ) or 0
    real_leads = await db.scalar(
        select(func.count(Lead.id)).where(Lead.organization_id == org_id, Lead.is_demo.is_(False))
    ) or 0
    demo_documents = await db.scalar(
        select(func.count(Document.id)).where(Document.organization_id == org_id, Document.is_demo.is_(True))
    ) or 0
    demo_workflows = await db.scalar(
        select(func.count(WorkflowExecution.id)).where(
            WorkflowExecution.organization_id == org_id, WorkflowExecution.is_demo.is_(True)
        )
    ) or 0
    demo_approvals = await db.scalar(
        select(func.count(ApprovalRequest.id)).where(
            ApprovalRequest.organization_id == org_id, ApprovalRequest.is_demo.is_(True)
        )
    ) or 0
    demo_audit = await db.scalar(
        select(func.count(AuditEvent.id)).where(
            AuditEvent.organization_id == org_id, AuditEvent.is_demo.is_(True)
        )
    ) or 0

    return {
        "allowed": settings.APP_ENV != "production" or settings.ALLOW_DEMO_SEED,
        "demo_leads": demo_leads,
        "real_leads": real_leads,
        "demo_documents": demo_documents,
        "demo_workflows": demo_workflows,
        "demo_approvals": demo_approvals,
        "demo_audit_events": demo_audit,
    }


@router.post("/seed")
async def seed_demo(
    req: DemoSeedRequest = DemoSeedRequest(),
    member: CurrentMemberContext = Depends(admin_member),
    db: AsyncSession = Depends(get_db),
):
    if settings.APP_ENV == "production" and not settings.ALLOW_DEMO_SEED:
        raise HTTPException(
            status_code=403,
            detail="Demo seeding is disabled in production unless ALLOW_DEMO_SEED is explicitly enabled.",
        )
    return await seed_demo_dataset(
        session=db,
        organization_id=member.organization_id,
        actor_id=member.user_id,
        count=req.count,
    )


@router.post("/reset")
async def reset_demo(
    member: CurrentMemberContext = Depends(admin_member),
    db: AsyncSession = Depends(get_db),
):
    if settings.APP_ENV == "production" and not settings.ALLOW_DEMO_SEED:
        raise HTTPException(
            status_code=403,
            detail="Demo reset is disabled in production unless ALLOW_DEMO_SEED is explicitly enabled.",
        )
    deleted = await reset_demo_dataset(session=db, organization_id=member.organization_id)
    return {"status": "reset", "deleted": deleted}
