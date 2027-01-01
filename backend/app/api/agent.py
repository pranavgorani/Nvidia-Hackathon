from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func

from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.core.rate_limit import ai_rate_limiter
from app.core.security import compute_payload_hash
from app.db.models import ApprovalRequest, AuditEvent, ExecutionReceipt, Lead, WorkflowExecution, WorkflowStep
from app.agent.orchestrator import agent_orchestrator
from app.services.audit import audit_service

router = APIRouter(prefix="/api/agent", tags=["Agent Orchestration"])
write_member = require_role(["owner", "admin", "manager", "agent"])


class AgentRunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    instruction: str = Field(min_length=1, max_length=4000)
    skill_id: Optional[str] = Field(default="property_intake_agent", max_length=100)
    document_id: Optional[str] = Field(default=None, max_length=64)
    context_data: Optional[Dict[str, Any]] = None


@router.post("/run")
async def run_agent(
    req: AgentRunRequest,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db)
):
    ai_rate_limiter.check(f"agent_run:{member.organization_id}")
    try:
        result = await agent_orchestrator.run_workflow(
            organization_id=member.organization_id,
            actor_id=member.user_id,
            instruction=req.instruction,
            skill_id=req.skill_id,
            document_id=req.document_id,
            context_data=req.context_data,
            session=db
        )
        return result
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/workflows")
async def list_workflows(
    status: Optional[str] = None,
    limit: int = Query(50, ge=1, le=100),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(WorkflowExecution).where(WorkflowExecution.organization_id == member.organization_id)
    if status:
        stmt = stmt.where(WorkflowExecution.status == status)
    res = await db.execute(stmt.order_by(WorkflowExecution.created_at.desc()).limit(limit))
    return res.scalars().all()


@router.get("/workflows/{workflow_id}")
async def get_workflow(
    workflow_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(WorkflowExecution).where(
        and_(WorkflowExecution.id == workflow_id, WorkflowExecution.organization_id == member.organization_id)
    )
    res = await db.execute(stmt)
    workflow = res.scalar_one_or_none()
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found.")

    s_stmt = select(WorkflowStep).where(WorkflowStep.workflow_id == workflow_id).order_by(WorkflowStep.step_number.asc())
    s_res = await db.execute(s_stmt)
    steps = s_res.scalars().all()

    a_stmt = (
        select(ApprovalRequest)
        .where(
            and_(
                ApprovalRequest.workflow_id == workflow_id,
                ApprovalRequest.organization_id == member.organization_id,
            )
        )
        .order_by(ApprovalRequest.created_at.desc())
        .limit(1)
    )
    approval = (await db.execute(a_stmt)).scalar_one_or_none()

    receipt_id = await db.scalar(
        select(ExecutionReceipt.workflow_id).where(
            and_(
                ExecutionReceipt.workflow_id == workflow_id,
                ExecutionReceipt.organization_id == member.organization_id,
            )
        )
    )

    return {
        "workflow": workflow,
        "steps": steps,
        "approval": approval,
        "receipt_available": receipt_id is not None,
    }


@router.post("/workflows/{workflow_id}/cancel")
async def cancel_workflow(
    workflow_id: str,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db)
):
    workflow = await db.scalar(
        select(WorkflowExecution).where(
            and_(WorkflowExecution.id == workflow_id, WorkflowExecution.organization_id == member.organization_id)
        )
    )
    if not workflow:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if workflow.status in ("completed", "failed", "cancelled"):
        raise HTTPException(status_code=400, detail=f"Workflow is already in terminal state '{workflow.status}'.")

    workflow.status = "cancelled"
    workflow.final_summary = "Workflow cancelled by operator."

    pending_approvals = (
        await db.scalars(
            select(ApprovalRequest).where(
                and_(
                    ApprovalRequest.workflow_id == workflow_id,
                    ApprovalRequest.organization_id == member.organization_id,
                    ApprovalRequest.status == "pending",
                )
            )
        )
    ).all()
    for appr in pending_approvals:
        appr.status = "cancelled"

    await audit_service.log_event(
        organization_id=member.organization_id,
        action_type="workflow_cancelled",
        outcome="failure",
        actor_id=member.user_id,
        workflow_id=workflow.id,
        correlation_id=workflow.id,
        details={"cancelled_approvals": [a.id for a in pending_approvals]},
        session=db,
        commit=False,
    )
    await db.commit()
    return {"status": "cancelled", "workflow_id": workflow.id}


@router.get("/workflows/{workflow_id}/receipt")
async def get_workflow_receipt(
    workflow_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    receipt = await db.scalar(
        select(ExecutionReceipt).where(
            and_(
                ExecutionReceipt.workflow_id == workflow_id,
                ExecutionReceipt.organization_id == member.organization_id,
            )
        )
    )
    if not receipt:
        raise HTTPException(status_code=404, detail="Execution receipt not available for this workflow.")

    return {
        **(receipt.body or {}),
        "receipt_hash": receipt.receipt_hash,
    }


@router.get("/workflows/{workflow_id}/receipt/verify")
async def verify_workflow_receipt(
    workflow_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    receipt = await db.scalar(
        select(ExecutionReceipt).where(
            and_(
                ExecutionReceipt.workflow_id == workflow_id,
                ExecutionReceipt.organization_id == member.organization_id,
            )
        )
    )
    if not receipt:
        raise HTTPException(status_code=404, detail="Execution receipt not available for this workflow.")

    body = receipt.body or {}
    expected_hash = compute_payload_hash(body)
    hash_matches = expected_hash == receipt.receipt_hash

    approval = await db.scalar(
        select(ApprovalRequest).where(
            and_(
                ApprovalRequest.id == receipt.approval_id,
                ApprovalRequest.organization_id == member.organization_id,
            )
        )
    )
    approval_verified = bool(
        approval
        and approval.status == "completed"
        and approval.payload_hash == body.get("approved_payload_hash")
    )

    lead_id = (body.get("tool_result") or {}).get("lead_id")
    database_verified = False
    if lead_id:
        lead = await db.scalar(
            select(Lead).where(and_(Lead.id == lead_id, Lead.organization_id == member.organization_id))
        )
        if lead:
            persisted = (body.get("database_verification") or {}).get("persisted_fields") or {}
            database_verified = all(
                (getattr(lead, k).isoformat() if hasattr(getattr(lead, k), "isoformat") else getattr(lead, k)) == v
                or str(getattr(lead, k)) == str(v)
                for k, v in persisted.items()
                if hasattr(lead, k)
            )

    audit_count = await db.scalar(
        select(func.count(AuditEvent.id)).where(
            and_(AuditEvent.organization_id == member.organization_id, AuditEvent.workflow_id == workflow_id)
        )
    ) or 0

    verified = bool(hash_matches and approval_verified and database_verified)
    return {
        "verified": verified,
        "receipt_hash": receipt.receipt_hash,
        "expected_hash": expected_hash,
        "hash_matches": hash_matches,
        "approval_verified": approval_verified,
        "database_verified": database_verified,
        "audit_event_count": audit_count,
    }
