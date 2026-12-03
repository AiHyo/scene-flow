"""认证尝试账本（登录 / 注册 / 新建访客限流）

Revision ID: 0004_auth_attempt
Revises: 0003_project_version
Create Date: 2026-12-02
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_auth_attempt"
down_revision: str | None = "0003_project_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "auth_attempt",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("ip", sa.String(length=64), nullable=False),
        sa.Column("email", sa.String(length=254), nullable=True),
        sa.Column("success", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("kind IN ('login', 'register', 'anon')", name="ck_auth_attempt_kind"),
    )
    op.create_index("ix_auth_attempt_kind_ip_created", "auth_attempt", ["kind", "ip", "created_at"])
    op.create_index("ix_auth_attempt_kind_email_created", "auth_attempt", ["kind", "email", "created_at"])


def downgrade() -> None:
    op.drop_table("auth_attempt")
