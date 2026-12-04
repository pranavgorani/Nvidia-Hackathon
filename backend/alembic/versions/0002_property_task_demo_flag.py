"""Add is_demo flags to crm_properties and crm_tasks.

Revision ID: 0002_property_task_demo_flag
Revises: 0001_initial_schema
Create Date: 2026-12-04 23:50:00
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision: str = "0002_property_task_demo_flag"
down_revision: Union[str, None] = "0001_initial_schema"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())
    for table in ("crm_properties", "crm_tasks"):
        if table in tables:
            existing = {col["name"] for col in inspector.get_columns(table)}
            if "is_demo" not in existing:
                op.add_column(
                    table,
                    sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
                )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    tables = set(inspector.get_table_names())
    for table in ("crm_tasks", "crm_properties"):
        if table in tables:
            existing = {col["name"] for col in inspector.get_columns(table)}
            if "is_demo" in existing:
                op.drop_column(table, "is_demo")
