from __future__ import annotations

from typing import Any, Generic, List, TypeVar

from pydantic import BaseModel, ConfigDict, Field


def bcrypt_byte_limit(v: str) -> str:
    """Reject passwords longer than bcrypt's 72-byte input limit.

    bcrypt silently truncates at 72 bytes, so a longer password would verify
    against a hash of its first 72 bytes only — a real (if narrow) weakness.
    """
    if len(v.encode("utf-8")) > 72:
        raise ValueError("Password must be at most 72 bytes (bcrypt limit).")
    return v

T = TypeVar("T")


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, use_enum_values=True, populate_by_name=True)


class Message(BaseModel):
    success: bool = True
    message: str


class PageMeta(BaseModel):
    page: int
    page_size: int
    total: int
    total_pages: int
    has_next: bool
    has_prev: bool


class Page(BaseModel, Generic[T]):
    items: List[T]
    meta: PageMeta

    @classmethod
    def build(cls, items: List[Any], total: int, page: int, page_size: int) -> Page[T]:
        total_pages = max(1, -(-total // page_size)) if page_size else 1
        return cls(
            items=items,
            meta=PageMeta(
                page=page, page_size=page_size, total=total, total_pages=total_pages, has_next=page < total_pages, has_prev=page > 1
            ),
        )


class PageParams(BaseModel):
    page: int = Field(1, ge=1)
    page_size: int = Field(20, ge=1, le=200)
    sort: str | None = Field(None, description="field or -field")
    q: str | None = Field(None, max_length=120)

    @property
    def offset(self) -> int:
        return (self.page - 1) * self.page_size


class ErrorDetail(BaseModel):
    field: str | None = None
    message: str


class ErrorBody(BaseModel):
    code: str
    message: str
    request_id: str | None = None
    details: List[ErrorDetail] | None = None


class ErrorEnvelope(BaseModel):
    error: ErrorBody
