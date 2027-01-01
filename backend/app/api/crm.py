import csv
import io
import math
from datetime import datetime
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, or_, func

from app.core.csv_utils import csv_safe as _csv_safe, escape_like
from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.core.rate_limit import export_rate_limiter
from app.db.models import Lead, Contact, Property, Task, Note, Activity
from app.services.crm import crm_service

router = APIRouter(prefix="/api/crm", tags=["CRM"])

write_member = require_role(["owner", "admin", "manager", "agent"])
export_member = require_role(["owner", "admin", "manager"])
Priority = Literal["low", "medium", "high", "urgent"]
LeadStatus = Literal["new", "contacted", "qualified", "site_visit_scheduled", "negotiation", "won", "lost"]
SortField = Literal["created_at", "updated_at", "contact_name", "status", "priority"]
SortDir = Literal["asc", "desc"]


class CRMInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", allow_inf_nan=False)


class LeadCreateSchema(CRMInput):
    contact_name: str = Field(min_length=1, max_length=255)
    email: Optional[EmailStr] = None
    phone: Optional[str] = Field(default=None, max_length=50)
    source: str = Field(default="Direct Inquiry", max_length=100)
    preferred_location: Optional[str] = Field(default=None, max_length=255)
    budget_range: Optional[str] = Field(default=None, max_length=100)
    min_budget: Optional[float] = Field(default=None, ge=0)
    max_budget: Optional[float] = Field(default=None, ge=0)
    bedrooms: Optional[int] = Field(default=None, ge=0, le=50)
    property_type: Optional[str] = Field(default=None, max_length=100)
    property_requirements: Optional[str] = Field(default=None, max_length=5000)
    priority: Priority = "medium"
    status: LeadStatus = "new"


class LeadUpdateSchema(CRMInput):
    status: Optional[LeadStatus] = None
    priority: Optional[Priority] = None
    preferred_location: Optional[str] = Field(default=None, max_length=255)
    budget_range: Optional[str] = Field(default=None, max_length=100)
    property_requirements: Optional[str] = Field(default=None, max_length=5000)
    bedrooms: Optional[int] = Field(default=None, ge=0, le=50)
    property_type: Optional[str] = Field(default=None, max_length=100)


class NoteCreateSchema(CRMInput):
    content: str = Field(min_length=1, max_length=10000)


class TaskCreateSchema(CRMInput):
    lead_id: Optional[str] = Field(default=None, max_length=64)
    title: str = Field(min_length=1, max_length=255)
    description: Optional[str] = Field(default=None, max_length=5000)
    due_date: Optional[datetime] = None
    priority: Priority = "medium"


def _build_lead_filters(
    org_id: str,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
):
    conditions = [Lead.organization_id == org_id]
    if status:
        conditions.append(Lead.status == status)
    if priority:
        conditions.append(Lead.priority == priority)
    if is_demo is not None:
        conditions.append(Lead.is_demo.is_(is_demo))
    if search:
        term = f"%{escape_like(search.strip())}%"
        conditions.append(
            or_(
                Lead.contact_name.ilike(term, escape="\\"),
                Lead.email.ilike(term, escape="\\"),
                Lead.phone.ilike(term, escape="\\"),
                Lead.preferred_location.ilike(term, escape="\\"),
                Lead.property_type.ilike(term, escape="\\"),
            )
        )
    return conditions


def _lead_order(sort_by: SortField, sort_dir: SortDir):
    col = {
        "created_at": Lead.created_at,
        "updated_at": Lead.updated_at,
        "contact_name": Lead.contact_name,
        "status": Lead.status,
        "priority": Lead.priority,
    }[sort_by]
    return col.asc() if sort_dir == "asc" else col.desc()


async def find_lead(db: AsyncSession, organization_id: str, lead_id: str) -> Lead:
    lead = await db.scalar(select(Lead).where(Lead.id == lead_id, Lead.organization_id == organization_id))
    if lead is None:
        raise HTTPException(status_code=404, detail="Lead not found.")
    return lead


@router.get("/leads")
async def list_leads(
    response: Response,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
    sort_by: SortField = "created_at",
    sort_dir: SortDir = "desc",
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0, le=10000),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    conditions = _build_lead_filters(member.organization_id, status, priority, search, is_demo)
    total = await db.scalar(select(func.count(Lead.id)).where(and_(*conditions))) or 0
    response.headers["X-Total-Count"] = str(total)
    stmt = (
        select(Lead)
        .where(and_(*conditions))
        .order_by(_lead_order(sort_by, sort_dir), Lead.id.asc())
        .offset(offset)
        .limit(limit)
    )
    res = await db.execute(stmt)
    return res.scalars().all()


@router.get("/leads/paged")
async def list_leads_paged(
    status: Optional[str] = None,
    priority: Optional[str] = None,
    search: Optional[str] = None,
    is_demo: Optional[bool] = None,
    sort_by: SortField = "created_at",
    sort_dir: SortDir = "desc",
    page: int = Query(1, ge=1, le=500),
    page_size: int = Query(25, ge=1, le=100),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    conditions = _build_lead_filters(member.organization_id, status, priority, search, is_demo)
    total = await db.scalar(select(func.count(Lead.id)).where(and_(*conditions))) or 0
    total_pages = max(1, math.ceil(total / page_size))
    offset = (page - 1) * page_size
    stmt = (
        select(Lead)
        .where(and_(*conditions))
        .order_by(_lead_order(sort_by, sort_dir), Lead.id.asc())
        .offset(offset)
        .limit(page_size)
    )
    items = (await db.execute(stmt)).scalars().all()
    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.get("/leads/export")
async def export_leads_csv(
    status: Optional[str] = Query(None, max_length=50),
    priority: Optional[str] = Query(None, max_length=20),
    search: Optional[str] = Query(None, max_length=120),
    member: CurrentMemberContext = Depends(export_member),
    db: AsyncSession = Depends(get_db),
):
    export_rate_limiter.check(f"crm_export:{member.organization_id}")
    conditions = _build_lead_filters(member.organization_id, status, priority, search)
    leads = (
        await db.execute(select(Lead).where(and_(*conditions)).order_by(Lead.created_at.desc()).limit(500))
    ).scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "id", "contact_name", "email", "phone", "status", "priority",
        "property_type", "preferred_location", "budget_range", "source", "is_demo", "created_at"
    ])
    for lead in leads:
        writer.writerow([
            _csv_safe(lead.id),
            _csv_safe(lead.contact_name),
            _csv_safe(lead.email),
            _csv_safe(lead.phone),
            _csv_safe(lead.status),
            _csv_safe(lead.priority),
            _csv_safe(lead.property_type),
            _csv_safe(lead.preferred_location),
            _csv_safe(lead.budget_range),
            _csv_safe(lead.source),
            "true" if lead.is_demo else "false",
            lead.created_at.isoformat() if lead.created_at else "",
        ])

    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=docuflow-leads.csv"},
    )


@router.post("/leads")
async def create_lead(
    req: LeadCreateSchema,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db),
):
    lead = await crm_service.create_lead(
        organization_id=member.organization_id,
        data=req.model_dump(),
        actor_id=member.user_id,
        session=db,
    )
    return lead


@router.get("/leads/{lead_id}")
async def get_lead(
    lead_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    lead = await find_lead(db, member.organization_id, lead_id)

    t_stmt = select(Task).where(Task.lead_id == lead_id, Task.organization_id == member.organization_id).order_by(Task.created_at.desc())
    tasks = (await db.execute(t_stmt)).scalars().all()

    n_stmt = select(Note).where(Note.lead_id == lead_id, Note.organization_id == member.organization_id).order_by(Note.created_at.desc())
    notes = (await db.execute(n_stmt)).scalars().all()

    a_stmt = select(Activity).where(Activity.lead_id == lead_id, Activity.organization_id == member.organization_id).order_by(Activity.created_at.desc())
    activities = (await db.execute(a_stmt)).scalars().all()

    return {
        "lead": lead,
        "tasks": tasks,
        "notes": notes,
        "activities": activities,
    }


@router.put("/leads/{lead_id}")
async def update_lead(
    lead_id: str,
    req: LeadUpdateSchema,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db),
):
    await find_lead(db, member.organization_id, lead_id)
    lead = await crm_service.update_lead(
        organization_id=member.organization_id,
        lead_id=lead_id,
        data=req.model_dump(exclude_unset=True),
        actor_id=member.user_id,
        session=db,
    )
    return lead


@router.post("/leads/{lead_id}/notes")
async def add_lead_note(
    lead_id: str,
    req: NoteCreateSchema,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db),
):
    await find_lead(db, member.organization_id, lead_id)
    note = Note(
        organization_id=member.organization_id,
        lead_id=lead_id,
        content=req.content,
        created_by_id=member.user_id,
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return note


@router.get("/contacts")
async def list_contacts(
    search: Optional[str] = None,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Contact).where(Contact.organization_id == member.organization_id)
    if search:
        stmt = stmt.where(
            or_(
                Contact.first_name.ilike(f"%{search}%"),
                Contact.last_name.ilike(f"%{search}%"),
                Contact.email.ilike(f"%{search}%"),
            )
        )
    res = await db.execute(stmt.order_by(Contact.created_at.desc()).limit(50))
    return res.scalars().all()


@router.get("/properties")
async def list_properties(
    city: Optional[str] = None,
    property_type: Optional[str] = None,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Property).where(Property.organization_id == member.organization_id)
    if city:
        stmt = stmt.where(Property.city.ilike(f"%{city}%"))
    if property_type:
        stmt = stmt.where(Property.property_type.ilike(f"%{property_type}%"))
    res = await db.execute(stmt.limit(50))
    return res.scalars().all()


@router.get("/tasks")
async def list_tasks(
    status: Optional[str] = None,
    lead_id: Optional[str] = None,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Task).where(Task.organization_id == member.organization_id)
    if status:
        stmt = stmt.where(Task.status == status)
    if lead_id:
        stmt = stmt.where(Task.lead_id == lead_id)
    res = await db.execute(stmt.order_by(Task.created_at.desc()).limit(50))
    return res.scalars().all()


@router.post("/tasks")
async def create_task(
    req: TaskCreateSchema,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db),
):
    if req.lead_id:
        await find_lead(db, member.organization_id, req.lead_id)
    task = await crm_service.create_task(
        organization_id=member.organization_id,
        data=req.model_dump(mode="json"),
        session=db,
    )
    return task


@router.put("/tasks/{task_id}/status")
async def update_task_status(
    task_id: str,
    status: str = Query(..., pattern="^(pending|completed|cancelled)$"),
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Task).where(and_(Task.id == task_id, Task.organization_id == member.organization_id))
    res = await db.execute(stmt)
    task = res.scalar_one_or_none()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")
    task.status = status
    await db.commit()
    await db.refresh(task)
    return task
