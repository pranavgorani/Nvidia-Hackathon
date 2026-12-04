import csv
import io
import json
import math
from typing import Optional
from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, func

from app.core.database import get_db
from app.core.deps import get_current_member, CurrentMemberContext
from app.db.models import AuditEvent

router = APIRouter(prefix="/api/audit", tags=["Audit & Activity"])


def _build_audit_conditions(
    org_id: str,
    action_type: Optional[str] = None,
    outcome: Optional[str] = None,
    workflow_id: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
):
    conditions = [AuditEvent.organization_id == org_id]
    if action_type:
        conditions.append(AuditEvent.action_type == action_type)
    if outcome:
        conditions.append(AuditEvent.outcome == outcome)
    if workflow_id:
        conditions.append(AuditEvent.workflow_id == workflow_id)
    if is_demo is not None:
        conditions.append(AuditEvent.is_demo.is_(is_demo))
    if search:
        term = f"%{search.strip()}%"
        conditions.append(
            or_(
                AuditEvent.action_type.ilike(term),
                AuditEvent.tool_name.ilike(term),
                AuditEvent.resource_type.ilike(term),
                AuditEvent.correlation_id.ilike(term),
            )
        )
    return conditions


@router.get("/logs")
async def list_audit_logs(
    response: Response,
    action_type: Optional[str] = None,
    outcome: Optional[str] = None,
    workflow_id: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    conditions = _build_audit_conditions(
        member.organization_id, action_type, outcome, workflow_id, search, is_demo
    )
    total = await db.scalar(select(func.count(AuditEvent.id)).where(and_(*conditions))) or 0
    response.headers["X-Total-Count"] = str(total)
    stmt = (
        select(AuditEvent)
        .where(and_(*conditions))
        .order_by(AuditEvent.timestamp.desc(), AuditEvent.id.desc())
        .offset(offset)
        .limit(limit)
    )
    res = await db.execute(stmt)
    return res.scalars().all()


@router.get("/logs/paged")
async def list_audit_logs_paged(
    action_type: Optional[str] = None,
    outcome: Optional[str] = None,
    workflow_id: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    conditions = _build_audit_conditions(
        member.organization_id, action_type, outcome, workflow_id, search, is_demo
    )
    total = await db.scalar(select(func.count(AuditEvent.id)).where(and_(*conditions))) or 0
    total_pages = max(1, math.ceil(total / page_size))
    offset = (page - 1) * page_size
    items = (
        await db.execute(
            select(AuditEvent)
            .where(and_(*conditions))
            .order_by(AuditEvent.timestamp.desc(), AuditEvent.id.desc())
            .offset(offset)
            .limit(page_size)
        )
    ).scalars().all()
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.get("/export")
async def export_audit_logs(
    format: str = Query("json", pattern="^(json|csv)$"),
    action_type: Optional[str] = None,
    outcome: Optional[str] = None,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    conditions = _build_audit_conditions(member.organization_id, action_type, outcome)
    events = (
        await db.execute(
            select(AuditEvent)
            .where(and_(*conditions))
            .order_by(AuditEvent.timestamp.desc())
            .limit(500)
        )
    ).scalars().all()

    if format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["id", "action_type", "outcome", "tool_name", "resource_type", "resource_id", "correlation_id", "is_demo", "timestamp"])
        for ev in events:
            writer.writerow([
                ev.id, ev.action_type, ev.outcome, ev.tool_name or "",
                ev.resource_type or "", ev.resource_id or "", ev.correlation_id,
                "true" if ev.is_demo else "false",
                ev.timestamp.isoformat() if ev.timestamp else "",
            ])
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=docuflow-audit.csv"},
        )

    payload = [
        {
            "id": ev.id,
            "action_type": ev.action_type,
            "outcome": ev.outcome,
            "tool_name": ev.tool_name,
            "resource_type": ev.resource_type,
            "resource_id": ev.resource_id,
            "workflow_id": ev.workflow_id,
            "approval_id": ev.approval_id,
            "correlation_id": ev.correlation_id,
            "is_demo": ev.is_demo,
            "details": ev.details_json,
            "timestamp": ev.timestamp.isoformat() if ev.timestamp else None,
        }
        for ev in events
    ]
    return StreamingResponse(
        iter([json.dumps(payload, indent=2)]),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=docuflow-audit.json"},
    )
