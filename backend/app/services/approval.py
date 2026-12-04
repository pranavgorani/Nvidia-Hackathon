from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import compute_payload_hash
from app.db.models import (
    ApprovalRequest, AuditEvent, ExecutionReceipt, Lead, Skill, Task, WorkflowExecution, WorkflowStep
)
from app.services.audit import audit_service
from app.services.crm import crm_service
from app.tools.schemas import CreateLeadInput, UpdateLeadInput

ACTION_SCHEMAS = {"create_lead": CreateLeadInput, "update_lead": UpdateLeadInput}


def binding_hash(approval: ApprovalRequest) -> str:
    return compute_payload_hash({
        "approval_id": approval.id, "organization_id": approval.organization_id,
        "workflow_id": approval.workflow_id, "action": approval.proposed_action,
        "target_id": approval.target_resource_id, "payload_hash": approval.payload_hash,
    })


class ApprovalService:
    async def create_approval_request(
        self, organization_id: str, workflow_id: str, requesting_user_id: Optional[str],
        target_resource_type: str, proposed_action: str, proposed_payload: dict,
        target_resource_id: Optional[str] = None, risk_category: str = "medium",
        session: AsyncSession = None, commit: bool = True,
    ) -> ApprovalRequest:
        workflow = await session.scalar(select(WorkflowExecution).where(
            WorkflowExecution.id == workflow_id, WorkflowExecution.organization_id == organization_id
        ))
        if workflow is None or workflow.status != "running":
            raise ValueError("A running workflow in this organization is required.")
        skill = await session.scalar(select(Skill).where(Skill.skill_id == workflow.skill_id, Skill.is_enabled.is_(True)))
        schema = ACTION_SCHEMAS.get(proposed_action)
        if not schema or not skill or proposed_action not in skill.allowed_tools_json:
            raise ValueError("This workflow cannot propose the requested write operation.")
        payload = schema.model_validate(proposed_payload).model_dump(exclude_unset=True)
        target = payload.get("lead_id")
        if target_resource_id and target != target_resource_id:
            raise ValueError("Approval target does not match the proposed lead.")
        approval = ApprovalRequest(
            organization_id=organization_id, workflow_id=workflow_id,
            requesting_user_id=requesting_user_id, target_resource_type="lead",
            target_resource_id=target, proposed_action=proposed_action,
            proposed_payload_json=payload, payload_hash=compute_payload_hash(payload),
            risk_category=risk_category, status="pending",
            expires_at=datetime.now(timezone.utc) + timedelta(hours=settings.APPROVAL_EXPIRY_HOURS),
        )
        session.add(approval)
        workflow.status = "paused_for_approval"
        await session.flush()
        await audit_service.log_event(
            organization_id=organization_id, action_type="approval_requested", outcome="paused",
            actor_id=requesting_user_id, workflow_id=workflow_id, resource_type="lead",
            resource_id=target, approval_id=approval.id, correlation_id=workflow_id,
            details={"action": proposed_action, "payload_hash": approval.payload_hash,
                     "binding_hash": binding_hash(approval), "risk": risk_category},
            session=session, commit=False,
        )
        if commit:
            await session.commit()
        return approval

    async def execute_approved_action(self, approval: ApprovalRequest, actor_id: str, session: AsyncSession) -> dict:
        payload = approval.proposed_payload_json
        if compute_payload_hash(payload) != approval.payload_hash:
            raise ValueError("Approval payload has been tampered with or modified. Execution aborted.")
        if approval.status != "executing" or approval.approver_user_id != actor_id:
            raise ValueError("The approval must be claimed by its authorized reviewer.")
        request_event = await session.scalar(select(AuditEvent).where(
            AuditEvent.approval_id == approval.id, AuditEvent.organization_id == approval.organization_id,
            AuditEvent.workflow_id == approval.workflow_id, AuditEvent.action_type == "approval_requested",
        ))
        if not request_event or (request_event.details_json or {}).get("binding_hash") != binding_hash(approval):
            raise ValueError("Approval identity cannot be verified. Start a new workflow for review.")
        schema = ACTION_SCHEMAS.get(approval.proposed_action)
        if not schema:
            raise ValueError("Unsupported approval operation.")
        payload = schema.model_validate(payload).model_dump(exclude_unset=True)
        org = approval.organization_id
        if approval.proposed_action == "create_lead":
            lead = await crm_service.create_lead(org, payload, actor_id, session, commit=False)
        else:
            lead = await crm_service.update_lead(org, payload["lead_id"], payload, actor_id, session, commit=False)
        result = {"status": "success", "action": approval.proposed_action, "lead_id": lead.id, "contact_name": lead.contact_name}
        if approval.proposed_action == "create_lead":
            task = await crm_service.create_task(org, {
                "lead_id": lead.id, "title": f"Follow-up: Qualify inquiry from {lead.contact_name}",
                "description": "Created with the approved intake lead.", "priority": "high",
            }, session, commit=False)
            result.update(follow_up_task_id=task.id, preferred_location=lead.preferred_location, budget_range=lead.budget_range)

        # Refresh issues a SELECT against the database after all writes have been flushed.
        await session.refresh(lead)
        observed = {}
        for key, value in payload.items():
            if key == "lead_id" or value is None:
                continue
            actual = getattr(lead, key)
            if key == "next_follow_up":
                parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
                value_dt = parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
                actual_dt = actual if actual.tzinfo else actual.replace(tzinfo=timezone.utc)
                if actual_dt != value_dt:
                    raise ValueError(f"Database read-back mismatch for {key}.")
                observed[key] = actual_dt.isoformat()
                continue
            if actual != value:
                raise ValueError(f"Database read-back mismatch for {key}.")
            observed[key] = actual.isoformat() if isinstance(actual, datetime) else actual
        if "follow_up_task_id" in result:
            found = await session.scalar(select(Task.id).where(
                Task.id == task.id, Task.organization_id == org, Task.lead_id == lead.id
            ))
            if not found:
                raise ValueError("Follow-up task read-back failed.")
        result["verification"] = {"verified": True, "lead_id": lead.id, "persisted_fields": observed}
        return result

    async def decide_approval(
        self, approval_id: str, decision: str, approver_id: str, approver_role: str,
        notes: Optional[str], session: AsyncSession, organization_id: str,
    ) -> dict:
        if approver_role not in {"owner", "admin", "manager"}:
            raise PermissionError("Approvals require Manager, Admin, or Owner role.")
        if decision not in {"approve", "reject"}:
            raise ValueError("Choose approve or reject.")
        now = datetime.now(timezone.utc)
        scope = (ApprovalRequest.id == approval_id, ApprovalRequest.organization_id == organization_id)
        # Compare-and-set is the first write. A concurrent reviewer cannot also claim this row.
        active = select(WorkflowExecution.id).where(
            WorkflowExecution.organization_id == organization_id, WorkflowExecution.status == "paused_for_approval",
        )
        claim = await session.execute(update(ApprovalRequest).where(
            *scope, ApprovalRequest.status == "pending", ApprovalRequest.expires_at > now,
            ApprovalRequest.workflow_id.in_(active)
        ).values(status="executing" if decision == "approve" else "rejected",
                 approver_user_id=approver_id, approver_notes=notes).execution_options(synchronize_session=False))
        approval = await session.scalar(select(ApprovalRequest).where(*scope).execution_options(populate_existing=True))
        if not approval:
            await session.rollback()
            raise LookupError("Approval request not found.")
        if claim.rowcount != 1:
            exp = approval.expires_at if approval.expires_at.tzinfo else approval.expires_at.replace(tzinfo=timezone.utc)
            if approval.status == "pending" and exp <= now:
                approval.status = "expired"
                await session.execute(update(WorkflowExecution).where(
                    WorkflowExecution.id == approval.workflow_id, WorkflowExecution.organization_id == organization_id,
                    WorkflowExecution.status == "paused_for_approval"
                ).values(status="failed", error_message="Approval expired. Start a new workflow."))
                await session.commit()
                raise ValueError("Approval request has expired.")
            await session.rollback()
            raise ValueError("This approval is no longer available for a decision.")

        workflow = await session.scalar(select(WorkflowExecution).where(
            WorkflowExecution.id == approval.workflow_id, WorkflowExecution.organization_id == organization_id
        ))
        try:
            event_fields = dict(organization_id=organization_id, actor_id=approver_id, workflow_id=workflow.id,
                                approval_id=approval.id, correlation_id=workflow.id, session=session, commit=False)
            await audit_service.log_event(action_type="approval_granted" if decision == "approve" else "approval_rejected",
                                          outcome="success", **event_fields)
            if decision == "reject":
                workflow.status = "failed"
                workflow.final_summary = "Reviewer rejected the proposed operation. No CRM changes were made."
                await session.commit()
                return {"status": "rejected", "approval_id": approval.id}

            result = await self.execute_approved_action(approval, approver_id, session)
            approval.status = "completed"
            approval.execution_result_json = result
            workflow.status = "completed"
            workflow.final_summary = f"Verified {approval.proposed_action} for lead {result['lead_id']}."
            await audit_service.log_event(action_type="action_executed_after_approval", outcome="success",
                                          resource_type="lead", resource_id=result["lead_id"], **event_fields)
            steps = (await session.scalars(select(WorkflowStep).where(
                WorkflowStep.workflow_id == workflow.id).order_by(WorkflowStep.step_number))).all()
            last = steps[-1].step_number if steps else 0
            for offset, (kind, output) in enumerate([
                ("authorization", {"approval_id": approval.id, "payload_hash": approval.payload_hash}),
                ("tool_result", {"action": approval.proposed_action, "lead_id": result["lead_id"]}),
                ("verification", result["verification"]),
            ], start=1):
                session.add(WorkflowStep(workflow_id=workflow.id, step_number=last + offset, step_type=kind,
                                         status="completed", input_data_json={"approval_id": approval.id}, output_data_json=output))
            context = workflow.context_data_json or {}
            provenance = context.get("provider_identity") or {}
            audit_ids = (await session.scalars(select(AuditEvent.id).where(
                AuditEvent.organization_id == organization_id, AuditEvent.workflow_id == workflow.id,
            ).order_by(AuditEvent.timestamp, AuditEvent.id))).all()
            body = {
                "version": 1, "workflow_id": workflow.id, "organization_id": organization_id,
                "skill": workflow.skill_id, "provider": provenance.get("name"), "model": provenance.get("model"),
                "document_id": context.get("document_id"), "source_evidence": context.get("source_evidence", {}),
                "operation": {"action": approval.proposed_action, "payload": approval.proposed_payload_json},
                "approval_id": approval.id, "approved_payload_hash": approval.payload_hash, "reviewer_id": approver_id,
                "executed_at": datetime.now(timezone.utc).isoformat(), "tool_result": result,
                "database_verification": result["verification"], "audit_event_ids": list(audit_ids),
            }
            session.add(ExecutionReceipt(workflow_id=workflow.id, organization_id=organization_id,
                                         approval_id=approval.id, body=body, receipt_hash=compute_payload_hash(body)))
            await session.commit()
            return {"status": "approved", "approval_id": approval.id, "execution_result": result}
        except Exception:
            await session.rollback()
            raise


approval_service = ApprovalService()

