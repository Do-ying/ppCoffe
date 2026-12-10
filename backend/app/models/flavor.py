"""可独立存储的风味分类资料。"""
from __future__ import annotations

from typing import Any, Dict

from sqlalchemy import Integer, JSON, String
from sqlalchemy.orm import Mapped, mapped_column

from ..extensions import db


class FlavorCategory(db.Model):
    __tablename__ = "flavor_categories"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    payload: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False)
