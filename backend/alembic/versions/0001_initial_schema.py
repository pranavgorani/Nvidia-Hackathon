"""Initial idempotent schema and demo isolation columns.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-04 23:24:00
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

from app.core.database import Base
from app.db import models  # noqa: F401

revision: str = "0001_initial_schema"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ensure_column(inspector, table: str, column_name: str, column: sa.Column) -> None:
    existing = {col["name"] for col in inspector.get_columns(table)}
    if column_name not in existing:
        op.add_column(table, column)


def upgrade() -> None:
    bind = op.get_bind()
    Base.metadata.create_all(bind=bind, checkfirst=True)
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())

    if "organizations" in tables:
        _ensure_column(
            inspector,
            "organizations",
            "is_demo_guest",
            sa.Column("is_demo_guest", sa.Boolean(), nullable=False, server_default=sa.false()),
        )
        _ensure_column(
            inspector,
            "organizations",
            "demo_expires_at",
            sa.Column("demo_expires_at", sa.DateTime(timezone=True), nullable=True),
        )

    for table in (
        "crm_contacts",
        "crm_leads",
        "documents",
        "workflow_executions",
        "approval_requests",
        "audit_events",
    ):
        if table in tables:
            _ensure_column(
                inspector,
                table,
                "is_demo",
                sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
            )


def downgrade() -> None:
    # Non-destructive downgrade intentionally avoids dropping production tables.
    pass
