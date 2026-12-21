"""Admin categories — taxonomy CRUD and ordering."""
from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.events import publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError
from app.db.database import get_db
from app.db.models import Budget, Category, Subscription, User
from app.db.schemas import CategoryCreate, CategoryOut, CategoryUpdate, Message
from app.services.audit_service import record_audit, snapshot

router = APIRouter(dependencies=[Depends(require_admin)])

# ================================================================ CATEGORIES
@router.get("/categories", response_model=List[CategoryOut])
def admin_categories(db: Session = Depends(get_db)):
    counts: dict[int | None, int] = {
        category_id: int(count)
        for category_id, count in db.query(Subscription.category_id, func.count(Subscription.id))
        .filter(Subscription.deleted_at.is_(None))
        .group_by(Subscription.category_id)
        .all()
    }
    out = []
    for c in db.query(Category).order_by(Category.sort_order, Category.name).all():
        o = CategoryOut.model_validate(c)
        o.subscriptions_count = counts.get(c.id, 0)
        out.append(o)
    return out


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(body: CategoryCreate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    slug = body.name.lower().strip().replace("&", "and").replace(" ", "-")
    if db.query(Category.id).filter(or_(Category.slug == slug, func.lower(Category.name) == body.name.lower())).first():
        raise ConflictError("A category with this name already exists.", code="duplicate_category")
    max_sort = db.query(func.max(Category.sort_order)).scalar() or 0
    c = Category(name=body.name.strip(), slug=slug, description=body.description, icon=body.icon, color_hex=body.color_hex, is_active=body.is_active, is_system=False, sort_order=body.sort_order if body.sort_order is not None else max_sort + 1)
    db.add(c)
    db.flush()
    record_audit(db, action="CATEGORY_CREATED", resource_type="CATEGORY", actor=actor, resource_id=c.id, request=request, after=body.model_dump())
    db.commit()
    publish("category.changed", payload={"id": c.id, "op": "created"})
    return CategoryOut.model_validate(c)


@router.patch("/categories/{cat_id}", response_model=CategoryOut)
def update_category(cat_id: int, body: CategoryUpdate, request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    c = db.query(Category).filter(Category.id == cat_id).first()
    if not c:
        raise NotFoundError("Category not found.")
    data = body.model_dump(exclude_unset=True)
    if "name" in data and data["name"] and db.query(Category.id).filter(func.lower(Category.name) == data["name"].lower(), Category.id != c.id).first():
        raise ConflictError("Another category already uses this name.", code="duplicate_category")
    before = snapshot(c, ("name", "icon", "color_hex", "is_active", "sort_order", "description"))
    for k, v in data.items():
        setattr(c, k, v)
    record_audit(db, action="CATEGORY_UPDATED", resource_type="CATEGORY", actor=actor, resource_id=c.id, request=request, before=before, after=data)
    db.commit()
    publish("category.changed", payload={"id": c.id, "op": "updated"})
    return CategoryOut.model_validate(c)


@router.post("/categories/reorder", response_model=Message)
def reorder_categories(ids: List[int], request: Request, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    for i, cid in enumerate(ids):
        db.query(Category).filter(Category.id == cid).update({"sort_order": i})
    record_audit(db, action="CATEGORY_REORDERED", resource_type="CATEGORY", actor=actor, request=request, metadata={"order": ids})
    db.commit()
    publish("category.changed", payload={"op": "reordered"})
    return Message(message="Order saved.")


@router.delete("/categories/{cat_id}", response_model=Message)
def delete_category(cat_id: int, request: Request, move_to: int | None = None, db: Session = Depends(get_db), actor: User = Depends(require_admin)):
    c = db.query(Category).filter(Category.id == cat_id).first()
    if not c:
        raise NotFoundError("Category not found.")
    if c.is_system:
        raise ForbiddenError("System categories cannot be deleted — deactivate instead.", code="system_category")
    in_use = db.query(func.count(Subscription.id)).filter(Subscription.category_id == c.id).scalar() or 0
    if in_use:
        if not move_to:
            raise ConflictError(f"{in_use} subscription(s) use this category. Provide move_to.", code="category_in_use", details={"count": in_use})
        if not db.query(Category.id).filter(Category.id == move_to, Category.id != c.id).first():
            raise AppError("Invalid target category.", code="invalid_category")
        db.query(Subscription).filter(Subscription.category_id == c.id).update({"category_id": move_to})
        db.query(Budget).filter_by(category_id=c.id).update({"category_id": move_to})
    db.delete(c)
    record_audit(db, action="CATEGORY_DELETED", resource_type="CATEGORY", actor=actor, resource_id=cat_id, request=request, before={"name": c.name}, metadata={"moved_to": move_to, "affected": in_use})
    db.commit()
    publish("category.changed", payload={"id": cat_id, "op": "deleted"})
    return Message(message="Category deleted." + (f" {in_use} subscription(s) moved." if in_use else ""))