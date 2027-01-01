import re
import uuid
import logging
from typing import Any, Dict, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from app.db.models import AuditEvent

logger = logging.getLogger(__name__)

_SECRET_KEY_TERMS = (
    "token",
    "key",
    "password",
    "secret",
    "authorization",
    "cookie",
    "bearer",
    "credential",
    "api_key",
)
_SECRET_VALUE_RE = re.compile(
    r"(nvapi-[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{12,}|Bearer\s+[A-Za-z0-9._-]{16,})"
)
_LOG_CTRL_RE = re.compile(r"[\r\n\x00-\x1f\x7f]+")


def _redact_value(value: Any, depth: int = 0) -> Any:
    if depth > 6:
        return "[TRUNCATED]"
    if isinstance(value, dict):
        sanitized: Dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if any(term in key_str.lower() for term in _SECRET_KEY_TERMS):
                sanitized[key_str] = "[REDACTED]"
            else:
                sanitized[key_str] = _redact_value(v, depth + 1)
        return sanitized
    if isinstance(value, list):
        return [_redact_value(item, depth + 1) for item in value[:100]]
    if isinstance(value, str):
        return _SECRET_VALUE_RE.sub("[REDACTED]", value)
    return value


def _safe_log_field(value: Optional[str]) -> str:
    if not value:
        return "-"
    return _LOG_CTRL_RE.sub(" ", str(value))[:120]


class AuditService:
    async def log_event(
        self,
        organization_id: str,
        action_type: str,
        outcome: str,
        actor_id: Optional[str] = None,
        actor_email: Optional[str] = None,
        workflow_id: Optional[str] = None,
        step_id: Optional[str] = None,
        tool_name: Optional[str] = None,
        resource_type: Optional[str] = None,
        resource_id: Optional[str] = None,
        approval_id: Optional[str] = None,
        error_category: Optional[str] = None,
        details: Optional[Dict[str, Any]] = None,
        correlation_id: Optional[str] = None,
        session: Optional[AsyncSession] = None,
        commit: bool = True
    ) -> AuditEvent:
        """
        Records an append-only audit log entry.
        Never stores secret API keys or authentication credentials.
        """
        safe_details = _redact_value(details) if details else {}

        event = AuditEvent(
            organization_id=organization_id,
            workflow_id=workflow_id,
            step_id=step_id,
            actor_id=actor_id,
            actor_email=actor_email,
            action_type=action_type,
            tool_name=tool_name,
            resource_type=resource_type,
            resource_id=resource_id,
            approval_id=approval_id,
            outcome=outcome,
            error_category=error_category,
            details_json=safe_details,
            correlation_id=correlation_id or str(uuid.uuid4())
        )
        if session:
            session.add(event)
            await session.flush()
            if commit:
                await session.commit()

        logger.info(
            "AUDIT [%s] action=%s actor_id=%s org=%s tool=%s res=%s:%s",
            _safe_log_field(outcome.upper()),
            _safe_log_field(action_type),
            _safe_log_field(actor_id or "system"),
            _safe_log_field(organization_id),
            _safe_log_field(tool_name),
            _safe_log_field(resource_type),
            _safe_log_field(resource_id),
        )
        return event


audit_service = AuditService()

