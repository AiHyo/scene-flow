from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base

ATTEMPT_KINDS = ("login", "register", "anon")


def _utcnow() -> datetime:
    return datetime.now(UTC)


class AuthAttempt(Base):
    """认证尝试账本：登录 / 注册 / 新建访客档案的限流计数依据。"""

    __tablename__ = "auth_attempt"
    __table_args__ = (
        CheckConstraint(f"kind IN {ATTEMPT_KINDS}", name="ck_auth_attempt_kind"),
        Index("ix_auth_attempt_kind_ip_created", "kind", "ip", "created_at"),
        Index("ix_auth_attempt_kind_email_created", "kind", "email", "created_at"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    ip: Mapped[str] = mapped_column(String(64), nullable=False)
    email: Mapped[str | None] = mapped_column(String(254), nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=_utcnow, server_default=func.now()
    )
