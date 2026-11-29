from __future__ import annotations

from typing import List

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.events import publish
from app.core.exceptions import ConflictError, NotFoundError
from app.db.database import get_db
from app.db.models import Budget, Subscription, User
from app.db.models.subscription import SubscriptionStatus
from app.db.schemas import BudgetCreate, BudgetOut, BudgetUpdate, CategoryOut, Message
from app.services.audit_service import record_audit
from app.services.subscription_service import monthly_cost_of, to_user_currency

router = APIRouter()


def compute(db: Session, user: User, b: Budget) -> BudgetOut:
    cur = b.currency
    q = db.query(Subscription).filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None), Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL]))
    if b.category_id:
        q = q.filter(Subscription.category_id == b.category_id)
    monthly = sum(to_user_currency(db, monthly_cost_of(s), s.currency, cur) for s in q.all())
    spent = monthly * (12 if b.period == "yearly" else 1)
    limit = float(b.limit_amount)
    pct = round(spent / limit * 100, 1) if limit else 0
    out = BudgetOut.model_validate(b)
    out.category = CategoryOut.model_validate(b.category) if b.category else None
    out.spent, out.used_pct, out.remaining = round(spent, 2), pct, round(limit - spent, 2)
    out.status = "exceeded" if pct >= 100 else ("warning" if pct >= b.alert_threshold_pct else "ok")
    return out


@router.get("", response_model=List[BudgetOut])
def list_budgets(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.query(Budget).options(joinedload(Budget.category)).filter(Budget.user_id == user.id).order_by(Budget.category_id.is_(None).desc(), Budget.created_at).all()
    return [compute(db, user, b) for b in rows]


@router.post("", response_model=BudgetOut, status_code=status.HTTP_201_CREATED)
def create_budget(body: BudgetCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if db.query(Budget.id).filter(Budget.user_id == user.id, Budget.category_id == body.category_id, Budget.period == body.period).first():
        raise ConflictError("A budget for this category and period already exists.", code="duplicate_budget")
    b = Budget(user_id=user.id, **body.model_dump())
    db.add(b)
    db.flush()
    record_audit(db, action="BUDGET_CREATED", resource_type="BUDGET", actor=user, resource_id=b.id, request=request, after=body.model_dump())
    db.commit()
    db.refresh(b)
    publish("budget.changed", user_id=user.id, payload={"id": b.id})
    return compute(db, user, b)


@router.patch("/{budget_id}", response_model=BudgetOut)
def update_budget(budget_id: int, body: BudgetUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    b = db.query(Budget).filter(Budget.id == budget_id, Budget.user_id == user.id).first()
    if not b:
        raise NotFoundError("Budget not found.")
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        setattr(b, k, v)
    record_audit(db, action="BUDGET_UPDATED", resource_type="BUDGET", actor=user, resource_id=b.id, request=request, after=data)
    db.commit()
    publish("budget.changed", user_id=user.id, payload={"id": b.id})
    return compute(db, user, b)


@router.delete("/{budget_id}", response_model=Message)
def delete_budget(budget_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    b = db.query(Budget).filter(Budget.id == budget_id, Budget.user_id == user.id).first()
    if not b:
        raise NotFoundError("Budget not found.")
    db.delete(b)
    record_audit(db, action="BUDGET_DELETED", resource_type="BUDGET", actor=user, resource_id=budget_id, request=request)
    db.commit()
    publish("budget.changed", user_id=user.id, payload={"id": budget_id, "deleted": True})
    return Message(message="Budget removed.")
