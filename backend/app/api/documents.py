from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_

from app.core.database import get_db
from app.core.deps import CurrentMemberContext, get_current_member, require_role
from app.core.rate_limit import ai_rate_limiter, upload_rate_limiter
from app.db.models import Document, DocumentExtraction
from app.services.storage import storage_service
from app.services.document_intelligence import document_intelligence_service

router = APIRouter(prefix="/api/documents", tags=["Documents"])
write_member = require_role(["owner", "admin", "manager", "agent"])


class ExtractionReviewSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")
    updated_fields: Dict[str, Any] = Field(..., max_length=20)
    change_reason: Optional[str] = Field(default="Human reviewer modification", max_length=500)


def _serialize_document(doc: Document, include_text_preview: bool = False) -> Dict[str, Any]:
    """Serializes Document without leaking internal filesystem storage_path or opaque filename."""
    data: Dict[str, Any] = {
        "id": doc.id,
        "organization_id": doc.organization_id,
        "original_name": doc.original_name,
        "mime_type": doc.mime_type,
        "file_size": doc.file_size,
        "processing_status": doc.processing_status,
        "error_message": doc.error_message,
        "is_demo": bool(doc.is_demo),
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
        "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
    }
    if include_text_preview:
        data["raw_text"] = (doc.raw_text or "")[:12000]
    return data


@router.post("/upload")
async def upload_document(
    file: UploadFile = File(...),
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db)
):
    upload_rate_limiter.check(f"upload:{member.organization_id}")
    upload_res = await storage_service.save_upload(file=file, org_id=member.organization_id)

    doc = Document(
        organization_id=member.organization_id,
        uploaded_by_id=member.user_id,
        filename=upload_res["opaque_filename"],
        original_name=upload_res["original_name"],
        mime_type=upload_res["mime_type"],
        file_size=upload_res["file_size"],
        storage_path=upload_res["storage_path"],
        processing_status="uploaded"
    )
    db.add(doc)
    await db.commit()
    await db.refresh(doc)

    return _serialize_document(doc)


@router.get("")
async def list_documents(
    status: Optional[str] = Query(None, max_length=50),
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Document).where(Document.organization_id == member.organization_id)
    if status:
        stmt = stmt.where(Document.processing_status == status)
    res = await db.execute(stmt.order_by(Document.created_at.desc()).limit(50))
    return [_serialize_document(doc) for doc in res.scalars().all()]


@router.get("/{document_id}")
async def get_document(
    document_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = select(Document).where(and_(Document.id == document_id, Document.organization_id == member.organization_id))
    res = await db.execute(stmt)
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    # Check if latest extraction exists
    e_stmt = (
        select(DocumentExtraction)
        .where(
            and_(
                DocumentExtraction.document_id == document_id,
                DocumentExtraction.organization_id == member.organization_id,
            )
        )
        .order_by(DocumentExtraction.created_at.desc(), DocumentExtraction.id.desc())
        .limit(1)
    )
    e_res = await db.execute(e_stmt)
    extraction = e_res.scalar_one_or_none()

    return {
        "document": _serialize_document(doc, include_text_preview=True),
        "extraction": extraction
    }


@router.post("/{document_id}/process")
async def process_document(
    document_id: str,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db)
):
    ai_rate_limiter.check(f"doc_process:{member.organization_id}")
    stmt = select(Document).where(and_(Document.id == document_id, Document.organization_id == member.organization_id))
    res = await db.execute(stmt)
    doc = res.scalar_one_or_none()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    extraction = await document_intelligence_service.process_document(
        document_id, db, organization_id=member.organization_id
    )
    return extraction


@router.get("/{document_id}/extraction")
async def get_document_extraction(
    document_id: str,
    member: CurrentMemberContext = Depends(get_current_member),
    db: AsyncSession = Depends(get_db)
):
    stmt = (
        select(DocumentExtraction)
        .where(
            and_(
                DocumentExtraction.document_id == document_id,
                DocumentExtraction.organization_id == member.organization_id,
            )
        )
        .order_by(DocumentExtraction.created_at.desc(), DocumentExtraction.id.desc())
        .limit(1)
    )
    res = await db.execute(stmt)
    extraction = res.scalar_one_or_none()
    if not extraction:
        raise HTTPException(status_code=404, detail="Extraction not found for this document.")
    return extraction


@router.put("/extractions/{extraction_id}/review")
async def review_extraction(
    extraction_id: str,
    req: ExtractionReviewSchema,
    member: CurrentMemberContext = Depends(write_member),
    db: AsyncSession = Depends(get_db)
):
    try:
        extraction = await document_intelligence_service.update_reviewed_extraction(
            extraction_id=extraction_id,
            organization_id=member.organization_id,
            updated_fields=req.updated_fields,
            modified_by_id=member.user_id,
            change_reason=req.change_reason or "Review modification",
            session=db
        )
        return extraction
    except LookupError as exc:
        raise HTTPException(status_code=404, detail="Extraction record not found.") from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

