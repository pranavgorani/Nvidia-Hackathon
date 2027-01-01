import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.core.rate_limit import client_ip, demo_op_rate_limiter, demo_rate_limiter
from app.core.security import create_access_token, get_password_hash
from app.db.models import (
    ApprovalRequest,
    AuditEvent,
    Document,
    ExecutionReceipt,
    Lead,
    Organization,
    OrganizationMember,
    Property,
    Task,
    User,
    WorkflowExecution,
)
from app.services.demo_seed import reset_demo_dataset, seed_demo_dataset
from app.services.storage import storage_service

router = APIRouter(prefix="/api/demo", tags=["Demo Dataset"])
admin_member = require_role(["owner", "admin"])


class DemoSeedRequest(BaseModel):
    count: int = Field(default=settings.DEMO_SAMPLE_COUNT, ge=1, le=100)


async def _cleanup_expired_guest_demos(db: AsyncSession, limit: int = 10) -> None:
    now = datetime.now(timezone.utc)
    expired_orgs = (
        await db.scalars(
            select(Organization)
            .where(
                Organization.is_demo_guest.is_(True),
                Organization.demo_expires_at.is_not(None),
                Organization.demo_expires_at < now,
            )
            .limit(limit)
        )
    ).all()
    if not expired_orgs:
        return
    expired_ids = [org.id for org in expired_orgs]
    guest_user_ids = (
        await db.scalars(
            select(OrganizationMember.user_id).where(OrganizationMember.organization_id.in_(expired_ids))
        )
    ).all()
    doc_paths = (
        await db.scalars(select(Document.storage_path).where(Document.organization_id.in_(expired_ids)))
    ).all()
    for p in doc_paths:
        storage_service.delete_file_safely(p)
    # Delete receipts explicitly first for Postgres DBs created before cascade FK migration
    await db.execute(delete(ExecutionReceipt).where(ExecutionReceipt.organization_id.in_(expired_ids)))
    await db.execute(delete(Organization).where(Organization.id.in_(expired_ids)))
    if guest_user_ids:
        await db.execute(
            delete(User).where(User.id.in_(guest_user_ids), User.email.like("judge.%@demo.example.com"))
        )
    await db.flush()


@router.post("/session")
async def create_demo_session(request: Request, db: AsyncSession = Depends(get_db)):
    """
    Issues a short-lived JWT scoped exclusively to a fresh, isolated synthetic
    Judge Demo organization so visitors never share state or access real tenants.
    """
    if not settings.ALLOW_GUEST_DEMO:
        raise HTTPException(
            status_code=403,
            detail="Public guest demo access is disabled.",
        )

    demo_rate_limiter.check(f"demo_session:{client_ip(request)}")
    await _cleanup_expired_guest_demos(db)

    guest_tag = uuid.uuid4().hex[:8]
    expires_at = datetime.now(timezone.utc) + timedelta(hours=settings.GUEST_DEMO_TTL_HOURS)

    demo_org = Organization(
        name=f"DocuFlow Judge Demo ({guest_tag.upper()})",
        slug=f"judge-demo-{guest_tag}",
        is_demo_guest=True,
        demo_expires_at=expires_at,
    )
    db.add(demo_org)
    await db.flush()

    demo_user = User(
        email=f"judge.{guest_tag}@demo.example.com",
        full_name="Judge Demo Operator",
        hashed_password=get_password_hash(secrets.token_urlsafe(24)),
        is_active=True,
    )
    db.add(demo_user)
    await db.flush()

    membership = OrganizationMember(
        user_id=demo_user.id,
        organization_id=demo_org.id,
        role="owner",
    )
    db.add(membership)
    await db.flush()

    await seed_demo_dataset(
        session=db,
        organization_id=demo_org.id,
        actor_id=demo_user.id,
        count=settings.GUEST_DEMO_INITIAL_LEADS,
    )

    token = create_access_token(
        {"sub": demo_user.id, "email": demo_user.email, "demo_guest": True},
        expires_delta=timedelta(hours=settings.GUEST_DEMO_TTL_HOURS),
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": demo_user.id, "email": demo_user.email, "full_name": demo_user.full_name},
        "organizations": [
            {"id": demo_org.id, "name": demo_org.name, "role": "owner", "is_demo_guest": True}
        ],
        "active_organization_id": demo_org.id,
        "demo_expires_at": expires_at.isoformat(),
        "seed_target_count": settings.DEMO_SAMPLE_COUNT,
    }


def _can_manage_org_demo(member: CurrentMemberContext) -> bool:
    if member.organization.is_demo_guest:
        return True
    return (not settings.is_production_runtime) or settings.ALLOW_DEMO_SEED


@router.get("/status")
async def demo_status(
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    org_id = member.organization_id
    demo_leads = (
        await db.scalar(select(func.count(Lead.id)).where(Lead.organization_id == org_id, Lead.is_demo.is_(True)))
        or 0
    )
    real_leads = (
        await db.scalar(select(func.count(Lead.id)).where(Lead.organization_id == org_id, Lead.is_demo.is_(False)))
        or 0
    )
    demo_documents = (
        await db.scalar(
            select(func.count(Document.id)).where(Document.organization_id == org_id, Document.is_demo.is_(True))
        )
        or 0
    )
    demo_workflows = (
        await db.scalar(
            select(func.count(WorkflowExecution.id)).where(
                WorkflowExecution.organization_id == org_id, WorkflowExecution.is_demo.is_(True)
            )
        )
        or 0
    )
    demo_approvals = (
        await db.scalar(
            select(func.count(ApprovalRequest.id)).where(
                ApprovalRequest.organization_id == org_id, ApprovalRequest.is_demo.is_(True)
            )
        )
        or 0
    )
    demo_audit = (
        await db.scalar(
            select(func.count(AuditEvent.id)).where(AuditEvent.organization_id == org_id, AuditEvent.is_demo.is_(True))
        )
        or 0
    )

    demo_properties = (
        await db.scalar(
            select(func.count(Property.id)).where(Property.organization_id == org_id, Property.is_demo.is_(True))
        )
        or 0
    )
    demo_tasks = (
        await db.scalar(
            select(func.count(Task.id)).where(Task.organization_id == org_id, Task.is_demo.is_(True))
        )
        or 0
    )

    return {
        "allowed": _can_manage_org_demo(member),
        "is_demo_guest_org": bool(member.organization.is_demo_guest),
        "demo_leads": demo_leads,
        "real_leads": real_leads,
        "demo_documents": demo_documents,
        "demo_workflows": demo_workflows,
        "demo_approvals": demo_approvals,
        "demo_audit_events": demo_audit,
        "demo_properties": demo_properties,
        "demo_tasks": demo_tasks,
    }


@router.post("/seed")
async def seed_demo(
    req: DemoSeedRequest = DemoSeedRequest(),
    member: CurrentMemberContext = Depends(admin_member),
    db: AsyncSession = Depends(get_db),
):
    demo_op_rate_limiter.check(f"demo_seed:{member.organization_id}")
    if not _can_manage_org_demo(member):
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
    demo_op_rate_limiter.check(f"demo_reset:{member.organization_id}")
    if not _can_manage_org_demo(member):
        raise HTTPException(
            status_code=403,
            detail="Demo reset is disabled in production unless ALLOW_DEMO_SEED is explicitly enabled.",
        )
    deleted = await reset_demo_dataset(session=db, organization_id=member.organization_id)
    return {"status": "reset", "deleted": deleted}
