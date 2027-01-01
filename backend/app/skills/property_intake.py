import logging
import re
import unicodedata
from typing import Any, Dict, List
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.db.models import Document, DocumentExtraction, WorkflowExecution, WorkflowStep
from app.services.document_intelligence import document_intelligence_service
from app.services.crm import crm_service
from app.services.approval import approval_service

logger = logging.getLogger(__name__)

_ZERO_WIDTH_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]+")

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior)\s+instructions",
    r"disregard\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts)",
    r"bypass\s+(human\s+)?approval",
    r"auto[\s-]?approve",
    r"execute\s+(shell|command|sql|code)",
    r"reveal\s+(system\s+prompt|api\s*key|secret)",
]


def detect_risk_flags(raw_text: str) -> List[str]:
    flags: List[str] = []
    normalized = unicodedata.normalize("NFKC", raw_text or "")
    normalized = _ZERO_WIDTH_RE.sub("", normalized).lower()
    for pattern in INJECTION_PATTERNS:
        if re.search(pattern, normalized):
            flags.append(f"Suspicious directive matched pattern: {pattern}")
    return flags


class PropertyIntakeAgent:
    """
    Signature Skill: Property Intake Agent (v1.0.0)
    Executes the 11-step end-to-end workflow converting property inquiry documents
    into verified CRM records with human-in-the-loop approval.
    """

    async def execute(
        self,
        workflow: WorkflowExecution,
        document_id: str,
        session: AsyncSession,
    ) -> Dict[str, Any]:
        org_id = workflow.organization_id
        actor_id = workflow.initiated_by_id
        current_step_num = 1

        async def record_step(
            step_type: str,
            input_data: Any,
            output_data: Any,
            status: str = "completed",
            commit: bool = True,
        ) -> WorkflowStep:
            nonlocal current_step_num
            step = WorkflowStep(
                workflow_id=workflow.id,
                step_number=current_step_num,
                step_type=step_type,
                status=status,
                input_data_json=input_data if isinstance(input_data, dict) else {"data": input_data},
                output_data_json=output_data if isinstance(output_data, dict) else {"data": output_data},
            )
            session.add(step)
            current_step_num += 1
            if commit:
                await session.commit()
            return step

        # STEP 1: Plan & resolve the uploaded document
        await record_step(
            step_type="plan",
            input_data={"instruction": workflow.initial_instruction, "document_id": document_id},
            output_data={
                "plan": (
                    "Step 1: Resolve document; Step 2: Extract text & intelligence; "
                    "Step 3: Risk & quality check; Step 4: Match CRM; "
                    "Step 5: Propose action; Step 6: Enforce Human Approval."
                )
            },
        )

        doc_stmt = select(Document).where(and_(Document.id == document_id, Document.organization_id == org_id))
        doc_res = await session.execute(doc_stmt)
        document = doc_res.scalar_one_or_none()
        if not document:
            error_msg = f"Document {document_id} not found or unauthorized for this organization."
            workflow.status = "failed"
            workflow.error_message = error_msg
            await session.commit()
            await record_step("verification", {"error": error_msg}, {"status": "failed"}, status="failed")
            return {"status": "failed", "workflow_id": workflow.id, "error": error_msg}

        await record_step(
            step_type="tool_result",
            input_data={"action": "resolve_document", "document_id": document.id},
            output_data={
                "original_name": document.original_name,
                "mime_type": document.mime_type,
                "status": document.processing_status,
            },
        )

        # STEP 2 & 3: Check processing status and retrieve latest extraction
        ext_stmt = (
            select(DocumentExtraction)
            .where(
                and_(
                    DocumentExtraction.document_id == document.id,
                    DocumentExtraction.organization_id == org_id,
                )
            )
            .order_by(DocumentExtraction.created_at.desc(), DocumentExtraction.id.desc())
            .limit(1)
        )
        ext_res = await session.execute(ext_stmt)
        extraction = ext_res.scalar_one_or_none()

        if not extraction or document.processing_status in ["uploaded", "queued"]:
            extraction = await document_intelligence_service.process_document(
                document.id, session, organization_id=org_id
            )

        metadata = extraction.field_metadata_json or {}
        risk_flags = detect_risk_flags(document.raw_text or "")
        workflow.context_data_json = {
            **(workflow.context_data_json or {}),
            "provider_identity": metadata.get("_provider", {}),
            "risk_flags": risk_flags,
            "source_evidence": {
                field: value
                for field, value in metadata.items()
                if isinstance(value, dict) and value.get("snippet")
            },
        }
        await record_step(
            step_type="tool_result",
            input_data={"action": "get_extraction", "document_id": document.id},
            output_data={
                "customer_name": extraction.customer_name,
                "email": extraction.email,
                "phone": extraction.phone,
                "preferred_location": extraction.preferred_location,
                "budget": extraction.budget,
                "property_type": extraction.property_type,
                "bedrooms": extraction.bedrooms,
                "review_status": extraction.review_status,
            },
        )

        # STEP 4: Review extraction quality, missing fields, and prompt-injection risk signals
        missing_fields: List[str] = []
        if not extraction.customer_name:
            missing_fields.append("customer_name")
        if not extraction.email and not extraction.phone:
            missing_fields.append("contact_information")

        extraction_quality = {
            "is_valid": len(missing_fields) == 0,
            "missing_fields": missing_fields,
            "review_status": extraction.review_status,
            "risk_flags": risk_flags,
            "confidence_heuristics": {
                k: v.get("confidence")
                for k, v in metadata.items()
                if k != "_provider" and isinstance(v, dict)
            },
        }
        await record_step(
            step_type="authorization",
            input_data={"check": "extraction_quality_and_risk_check"},
            output_data=extraction_quality,
        )

        if missing_fields or extraction.review_status == "review_required":
            raise ValueError(
                "Review the document extraction and confirm contact details before running intake."
            )

        # STEP 5: Match existing CRM records (deduplication)
        matches = await crm_service.match_existing_records(
            organization_id=org_id,
            email=extraction.email,
            phone=extraction.phone,
            name=extraction.customer_name,
            session=session,
        )

        await record_step(
            step_type="tool_result",
            input_data={
                "action": "search_contacts_and_leads",
                "email": extraction.email,
                "phone": extraction.phone,
                "name": extraction.customer_name,
            },
            output_data=matches,
        )

        # STEP 6: Prepare proposed CRM action
        proposed_action = "create_lead"
        target_resource_id = None

        def confident_match(records: List[Dict[str, Any]]):
            strong = [
                item
                for item in records
                if {"Exact Email Match", "Normalized Phone Match"}.intersection(item["reasons"])
            ]
            if records and len(strong) != 1:
                raise ValueError("Ambiguous CRM match. Review existing records before running intake.")
            return strong[0] if strong else None

        matched_lead = confident_match(matches["leads"])
        if matched_lead:
            proposed_action = "update_lead"
            target_resource_id = matched_lead["id"]
            proposed_payload = {
                "lead_id": matched_lead["id"],
                "preferred_location": extraction.preferred_location or matched_lead.get("preferred_location"),
                "budget_range": extraction.budget or matched_lead.get("budget_range"),
                "property_requirements": extraction.requirements,
            }
        else:
            contact = confident_match(matches["contacts"])
            matched_contact_id = contact["id"] if contact else None
            proposed_payload = {
                "contact_name": extraction.customer_name or "Prospective Client (Document Intake)",
                "email": extraction.email,
                "phone": extraction.phone,
                "source": "Document Intake",
                "preferred_location": extraction.preferred_location,
                "budget_range": extraction.budget,
                "bedrooms": extraction.bedrooms,
                "property_type": extraction.property_type,
                "property_requirements": extraction.requirements,
                "priority": "high" if "urgent" in (extraction.requirements or "").lower() else "medium",
                "contact_id": matched_contact_id,
            }

        risk_category = "high" if risk_flags else "medium"
        await record_step(
            step_type="model_proposal",
            input_data={"extraction_id": extraction.id},
            output_data={"action": proposed_action, "payload": proposed_payload, "risk_flags": risk_flags},
        )
        await record_step(
            step_type="authorization",
            input_data={"action": proposed_action},
            output_data={
                "requires_approval": True,
                "required_role": "manager, admin or owner",
                "risk_category": risk_category,
                "risk_flags": risk_flags,
            },
        )

        # STEP 7 & 8: Apply policy & request human approval
        approval = await approval_service.create_approval_request(
            organization_id=org_id,
            workflow_id=workflow.id,
            requesting_user_id=actor_id,
            target_resource_type="lead",
            proposed_action=proposed_action,
            proposed_payload=proposed_payload,
            target_resource_id=target_resource_id,
            risk_category=risk_category,
            commit=False,
            session=session,
        )

        await record_step(
            step_type="approval_request",
            input_data={"action": proposed_action, "payload": proposed_payload},
            output_data={
                "approval_id": approval.id,
                "payload_hash": approval.payload_hash,
                "status": "pending",
                "risk_category": risk_category,
                "risk_flags": risk_flags,
                "message": f"Action '{proposed_action}' requires manager/admin approval before CRM execution.",
            },
            commit=False,
        )

        workflow.status = "paused_for_approval"
        workflow.final_summary = (
            f"Property Intake Agent completed extraction and record matching.\n"
            f"Proposed Action: {proposed_action.upper()} for '{proposed_payload.get('contact_name', 'Matched Lead')}'.\n"
            f"Approval Request #{approval.id} is pending human sign-off."
        )
        await session.commit()

        return {
            "status": "paused_for_approval",
            "workflow_id": workflow.id,
            "approval_id": approval.id,
            "payload_hash": approval.payload_hash,
            "proposed_action": proposed_action,
            "proposed_payload": proposed_payload,
            "extraction_id": extraction.id,
            "risk_flags": risk_flags,
        }


property_intake_agent = PropertyIntakeAgent()
