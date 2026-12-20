from __future__ import annotations

from datetime import date
from typing import Any, List

from fastapi import APIRouter, Depends, Request, status
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.api.deps import get_current_user
from app.core.events import publish
from app.core.exceptions import AppError, ConflictError, ForbiddenError, NotFoundError
from app.core.security import decrypt_sensitive_data, encrypt_sensitive_data, mask_number, utcnow, verify_password
from app.db.database import get_db
from app.db.models import PaymentBankDetail, PaymentCardDetail, PaymentMethod, PaymentMobileDetail, Subscription, User
from app.db.models.notification import NotificationCategory
from app.db.models.subscription import SubscriptionStatus
from app.db.models.wallet import PaymentKind
from app.db.schemas import (
    BankCreate,
    BankOut,
    BankUpdate,
    CardCreate,
    CardOut,
    CardUpdate,
    Message,
    MobileCreate,
    MobileOut,
    MobileUpdate,
    RevealOut,
    RevealReq,
    WalletOverview,
)
from app.services import settings_service
from app.services.audit_service import record_audit
from app.services.notification_service import notify
from app.services.subscription_service import monthly_cost_of, to_user_currency

router = APIRouter()

_PROVIDER_COLORS = {"bkash": "#E2136E", "nagad": "#F6921E", "rocket": "#8C3494", "upay": "#0A9E4B", "tap": "#0072BC"}
_NETWORK_COLORS = {"Visa": "#1A1F71", "Mastercard": "#EB001B", "Amex": "#2E77BC", "Nexus": "#0B5D3B", "UnionPay": "#D22630", "Discover": "#FF6000", "JCB": "#0E4C96"}


def _q(db: Session, user: User):
    return (db.query(PaymentMethod).options(joinedload(PaymentMethod.bank), joinedload(PaymentMethod.card), joinedload(PaymentMethod.mobile))
            .filter(PaymentMethod.user_id == user.id, PaymentMethod.deleted_at.is_(None)))


def _counts(db: Session, user: User) -> dict[int, int]:
    return {
        int(payment_method_id): int(count)
        for payment_method_id, count in db.query(Subscription.payment_method_id, func.count(Subscription.id))
        .filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None), Subscription.payment_method_id.isnot(None))
        .group_by(Subscription.payment_method_id)
        .all()
        if payment_method_id is not None
    }


def _get(db: Session, user: User, pm_id: int, kind: PaymentKind) -> PaymentMethod:
    pm = _q(db, user).filter(PaymentMethod.id == pm_id, PaymentMethod.kind == kind).first()
    if not pm:
        raise NotFoundError("Payment method not found.")
    return pm


def _check_limit(db: Session, user: User) -> None:
    limit = int(settings_service.get(db, "limits.max_payment_methods_per_user"))
    if _q(db, user).count() >= limit:
        raise ForbiddenError(f"You have reached the limit of {limit} payment methods.", code="limit_reached")


def _set_default(db: Session, user: User, pm: PaymentMethod) -> None:
    db.query(PaymentMethod).filter(PaymentMethod.user_id == user.id, PaymentMethod.id != pm.id).update({"is_default": False})
    pm.is_default = True


def _bank_out(pm: PaymentMethod, counts: dict[int, int]) -> BankOut:
    b = pm.bank
    if b is None:
        raise AppError("Bank details are unavailable.", code="wallet_detail_missing", status_code=500)
    routing = None
    if b.routing_number_enc:
        try:
            routing = mask_number(decrypt_sensitive_data(b.routing_number_enc), 3)
        except Exception:
            routing = "•••"
    return BankOut(id=pm.id, kind=pm.kind.value, label=pm.label, masked_identifier=pm.masked_identifier, last4=pm.last4, is_default=pm.is_default, is_active=pm.is_active,
                   color_hex=pm.color_hex, created_at=pm.created_at, updated_at=pm.updated_at, subscriptions_count=counts.get(pm.id, 0),
                   bank_name=b.bank_name, branch_name=b.branch_name, account_holder=b.account_holder, masked_routing=routing, swift_code=b.swift_code)


def _card_out(pm: PaymentMethod, counts: dict[int, int]) -> CardOut:
    c = pm.card
    if c is None:
        raise AppError("Card details are unavailable.", code="wallet_detail_missing", status_code=500)
    today = date.today()
    expired = (c.expiry_year, c.expiry_month) < (today.year, today.month)
    months_left = (c.expiry_year - today.year) * 12 + (c.expiry_month - today.month)
    return CardOut(id=pm.id, kind=pm.kind.value, label=pm.label, masked_identifier=pm.masked_identifier, last4=pm.last4, is_default=pm.is_default, is_active=pm.is_active and not expired,
                   color_hex=pm.color_hex, created_at=pm.created_at, updated_at=pm.updated_at, subscriptions_count=counts.get(pm.id, 0),
                   network=c.network, card_category=c.card_category, issuer_bank=c.issuer_bank, card_holder=c.card_holder,
                   expiry=f"{c.expiry_month:02d}/{c.expiry_year % 100:02d}", is_expired=expired, expires_soon=(0 <= months_left <= 2))


def _mobile_out(pm: PaymentMethod, counts: dict[int, int]) -> MobileOut:
    m = pm.mobile
    if m is None:
        raise AppError("Mobile-wallet details are unavailable.", code="wallet_detail_missing", status_code=500)
    return MobileOut(id=pm.id, kind=pm.kind.value, label=pm.label, masked_identifier=pm.masked_identifier, last4=pm.last4, is_default=pm.is_default, is_active=pm.is_active,
                     color_hex=pm.color_hex, created_at=pm.created_at, updated_at=pm.updated_at, subscriptions_count=counts.get(pm.id, 0), provider=m.provider, account_type=m.account_type)


# --------------------------------------------------------------- overview
@router.get("", response_model=WalletOverview)
@router.get("/", response_model=WalletOverview, include_in_schema=False)
@router.get("/overview", response_model=WalletOverview, include_in_schema=False)
def overview(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    counts = _counts(db, user)
    pms = _q(db, user).order_by(PaymentMethod.is_default.desc(), PaymentMethod.created_at.desc()).all()
    cur = user.preference.currency if user.preference else "BDT"
    by_method: dict[int, dict[str, Any]] = {}
    for s in db.query(Subscription).options(joinedload(Subscription.payment_method)).filter(Subscription.user_id == user.id, Subscription.deleted_at.is_(None),
            Subscription.status.in_([SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL]), Subscription.payment_method_id.isnot(None)).all():
        payment_method = s.payment_method
        if payment_method is None or s.payment_method_id is None:
            continue
        row = by_method.setdefault(s.payment_method_id, {"payment_method_id": s.payment_method_id, "label": payment_method.label, "kind": payment_method.kind.value, "monthly": 0.0, "count": 0})
        row["monthly"] += to_user_currency(db, monthly_cost_of(s), s.currency, cur)
        row["count"] += 1
    for r in by_method.values():
        r["monthly"] = round(r["monthly"], 2)
    return WalletOverview(
        banks=[_bank_out(p, counts) for p in pms if p.kind == PaymentKind.BANK],
        cards=[_card_out(p, counts) for p in pms if p.kind == PaymentKind.CARD],
        mobile=[_mobile_out(p, counts) for p in pms if p.kind == PaymentKind.MOBILE],
        total_methods=len(pms), default_method_id=next((p.id for p in pms if p.is_default), None),
        monthly_by_method=sorted(by_method.values(), key=lambda r: -r["monthly"]),
    )


# ------------------------------------------------------------------ banks
@router.get("/banks", response_model=List[BankOut])
def list_banks(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    counts = _counts(db, user)
    return [_bank_out(p, counts) for p in _q(db, user).filter(PaymentMethod.kind == PaymentKind.BANK).order_by(PaymentMethod.created_at.desc()).all()]


@router.post("/banks", response_model=BankOut, status_code=status.HTTP_201_CREATED)
def add_bank(body: BankCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_limit(db, user)
    last4 = body.account_number[-4:]
    if _q(db, user).filter(PaymentMethod.kind == PaymentKind.BANK, PaymentMethod.last4 == last4).join(PaymentBankDetail).filter(PaymentBankDetail.bank_name == body.bank_name).first():
        raise ConflictError("A bank account with these details already exists in your wallet.", code="duplicate_method")
    pm = PaymentMethod(user_id=user.id, kind=PaymentKind.BANK, label=body.label or f"{body.bank_name} ••{last4}", masked_identifier=mask_number(body.account_number), last4=last4,
                       is_default=body.is_default, color_hex=body.color_hex or "#0EA5E9")
    pm.bank = PaymentBankDetail(bank_name=body.bank_name, branch_name=body.branch_name, account_holder=body.account_holder or user.full_name,
                                account_number_enc=encrypt_sensitive_data(body.account_number),
                                routing_number_enc=encrypt_sensitive_data(body.routing_number) if body.routing_number else None, swift_code=body.swift_code)
    db.add(pm)
    db.flush()
    if body.is_default or _q(db, user).count() == 1:
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_BANK_ADDED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after={"bank": body.bank_name, "masked": pm.masked_identifier})
    notify(db, user, title="Bank account added", message=f"{body.bank_name} ({pm.masked_identifier}) is now available for subscriptions.", category=NotificationCategory.PAYMENT, respect_inapp_pref=False)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "bank", "id": pm.id, "op": "created"})
    return _bank_out(pm, _counts(db, user))


@router.patch("/banks/{pm_id}", response_model=BankOut)
def update_bank(pm_id: int, body: BankUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pm = _get(db, user, pm_id, PaymentKind.BANK)
    if pm.bank is None:
        raise AppError("Bank details are unavailable.", code="wallet_detail_missing", status_code=500)
    data = body.model_dump(exclude_unset=True)
    for k in ("label", "color_hex"):
        if k in data and data[k] is not None:
            setattr(pm, k, data[k])
    for k in ("bank_name", "branch_name", "account_holder", "swift_code"):
        if k in data and data[k] is not None:
            setattr(pm.bank, k, data[k])
    if data.get("routing_number"):
        pm.bank.routing_number_enc = encrypt_sensitive_data(data["routing_number"])
    if data.get("is_default"):
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_BANK_UPDATED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after=data)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "bank", "id": pm.id, "op": "updated"})
    return _bank_out(pm, _counts(db, user))


# ------------------------------------------------------------------ cards
@router.get("/cards", response_model=List[CardOut])
def list_cards(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    counts = _counts(db, user)
    return [_card_out(p, counts) for p in _q(db, user).filter(PaymentMethod.kind == PaymentKind.CARD).order_by(PaymentMethod.created_at.desc()).all()]


@router.post("/cards", response_model=CardOut, status_code=status.HTTP_201_CREATED)
def add_card(body: CardCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_limit(db, user)
    last4 = body.card_number[-4:]
    mm, yyyy = body.expiry_parts
    if _q(db, user).filter(PaymentMethod.kind == PaymentKind.CARD, PaymentMethod.last4 == last4).join(PaymentCardDetail).filter(PaymentCardDetail.network == body.network, PaymentCardDetail.expiry_month == mm, PaymentCardDetail.expiry_year == yyyy).first():
        raise ConflictError("This card is already in your wallet.", code="duplicate_method")
    pm = PaymentMethod(user_id=user.id, kind=PaymentKind.CARD, label=body.label, masked_identifier=mask_number(body.card_number), last4=last4, is_default=body.is_default,
                       color_hex=body.color_hex or _NETWORK_COLORS.get(body.network, "#6366F1"))
    pm.card = PaymentCardDetail(network=body.network, card_category=body.card_category, issuer_bank=body.issuer_bank, card_holder=body.card_holder or user.full_name,
                                card_number_enc=encrypt_sensitive_data(body.card_number), cvc_enc=encrypt_sensitive_data(body.cvc) if body.cvc else None, expiry_month=mm, expiry_year=yyyy)
    db.add(pm)
    db.flush()
    if body.is_default or _q(db, user).count() == 1:
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_CARD_ADDED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after={"network": body.network, "masked": pm.masked_identifier})
    notify(db, user, title="Card added", message=f"{body.network} {pm.masked_identifier} is now available for subscriptions.", category=NotificationCategory.PAYMENT, respect_inapp_pref=False)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "card", "id": pm.id, "op": "created"})
    return _card_out(pm, _counts(db, user))


@router.patch("/cards/{pm_id}", response_model=CardOut)
def update_card(pm_id: int, body: CardUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pm = _get(db, user, pm_id, PaymentKind.CARD)
    if pm.card is None:
        raise AppError("Card details are unavailable.", code="wallet_detail_missing", status_code=500)
    data = body.model_dump(exclude_unset=True)
    for k in ("label", "color_hex"):
        if k in data and data[k] is not None:
            setattr(pm, k, data[k])
    for k in ("card_holder", "issuer_bank"):
        if k in data and data[k] is not None:
            setattr(pm.card, k, data[k])
    if data.get("expiry"):
        import re
        m = re.match(r"^\s*(\d{1,2})\s*/\s*(\d{2}|\d{4})\s*$", data["expiry"])
        if not m:
            raise AppError("Expiry must be MM/YY.", code="invalid_expiry", status_code=400)
        mm, yy = int(m.group(1)), int(m.group(2))
        pm.card.expiry_month, pm.card.expiry_year = mm, (yy + 2000 if yy < 100 else yy)
    if data.get("is_default"):
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_CARD_UPDATED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after=data)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "card", "id": pm.id, "op": "updated"})
    return _card_out(pm, _counts(db, user))


# ----------------------------------------------------------------- mobile
@router.get("/mobile", response_model=List[MobileOut])
def list_mobile(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    counts = _counts(db, user)
    return [_mobile_out(p, counts) for p in _q(db, user).filter(PaymentMethod.kind == PaymentKind.MOBILE).order_by(PaymentMethod.created_at.desc()).all()]


@router.post("/mobile", response_model=MobileOut, status_code=status.HTTP_201_CREATED)
def add_mobile(body: MobileCreate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _check_limit(db, user)
    last4 = body.mobile_number[-4:]
    if _q(db, user).filter(PaymentMethod.kind == PaymentKind.MOBILE, PaymentMethod.last4 == last4).join(PaymentMobileDetail).filter(PaymentMobileDetail.provider == body.provider).first():
        raise ConflictError(f"This {body.provider} number is already in your wallet.", code="duplicate_method")
    pm = PaymentMethod(user_id=user.id, kind=PaymentKind.MOBILE, label=body.label or f"{body.provider.title()} ••{last4}", masked_identifier=mask_number(body.mobile_number, 4, 11).replace(" ", ""),
                       last4=last4, is_default=body.is_default, color_hex=body.color_hex or _PROVIDER_COLORS.get(body.provider, "#6366F1"))
    pm.mobile = PaymentMobileDetail(provider=body.provider, account_type=body.account_type, mobile_number_enc=encrypt_sensitive_data(body.mobile_number))
    db.add(pm)
    db.flush()
    if body.is_default or _q(db, user).count() == 1:
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_MOBILE_ADDED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after={"provider": body.provider, "masked": pm.masked_identifier})
    notify(db, user, title=f"{body.provider.title()} added", message=f"{body.provider.title()} {pm.masked_identifier} is now available for subscriptions.", category=NotificationCategory.PAYMENT, respect_inapp_pref=False)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "mobile", "id": pm.id, "op": "created"})
    return _mobile_out(pm, _counts(db, user))


@router.patch("/mobile/{pm_id}", response_model=MobileOut)
def update_mobile(pm_id: int, body: MobileUpdate, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pm = _get(db, user, pm_id, PaymentKind.MOBILE)
    if pm.mobile is None:
        raise AppError("Mobile-wallet details are unavailable.", code="wallet_detail_missing", status_code=500)
    data = body.model_dump(exclude_unset=True)
    for k in ("label", "color_hex"):
        if k in data and data[k] is not None:
            setattr(pm, k, data[k])
    if data.get("account_type"):
        pm.mobile.account_type = data["account_type"]
    if data.get("is_default"):
        _set_default(db, user, pm)
    record_audit(db, action="WALLET_MOBILE_UPDATED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request, after=data)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"kind": "mobile", "id": pm.id, "op": "updated"})
    return _mobile_out(pm, _counts(db, user))


# --------------------------------------------------------- generic actions
@router.post("/{pm_id}/default", response_model=Message)
def make_default(pm_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pm = _q(db, user).filter(PaymentMethod.id == pm_id).first()
    if not pm:
        raise NotFoundError("Payment method not found.")
    _set_default(db, user, pm)
    record_audit(db, action="WALLET_DEFAULT_SET", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request)
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"id": pm.id, "op": "default"})
    return Message(message=f"{pm.label} is now your default payment method.")


@router.post("/{pm_id}/reveal", response_model=RevealOut)
def reveal(pm_id: int, body: RevealReq, request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Password-gated one-time reveal of the full number (never cached client-side)."""
    if not verify_password(body.current_password, user.hashed_password):
        raise AppError("Password is incorrect.", code="invalid_password", status_code=400)
    pm = _q(db, user).filter(PaymentMethod.id == pm_id).first()
    if not pm:
        raise NotFoundError("Payment method not found.")
    if pm.kind == PaymentKind.BANK:
        full = decrypt_sensitive_data(pm.bank.account_number_enc)
    elif pm.kind == PaymentKind.CARD:
        full = decrypt_sensitive_data(pm.card.card_number_enc)
    else:
        full = decrypt_sensitive_data(pm.mobile.mobile_number_enc)
    record_audit(db, action="WALLET_REVEALED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request)
    db.commit()
    return RevealOut(kind=pm.kind.value, full_identifier=full)


@router.delete("/{pm_id}", response_model=Message)
@router.delete("/banks/{pm_id}", response_model=Message, include_in_schema=False)
@router.delete("/cards/{pm_id}", response_model=Message, include_in_schema=False)
@router.delete("/mobile/{pm_id}", response_model=Message, include_in_schema=False)
def delete_method(pm_id: int, request: Request, reassign_to: int | None = None, force: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    pm = _q(db, user).filter(PaymentMethod.id == pm_id).first()
    if not pm:
        raise NotFoundError("Payment method not found.")
    in_use = db.query(Subscription).filter(Subscription.user_id == user.id, Subscription.payment_method_id == pm.id, Subscription.deleted_at.is_(None)).all()
    if in_use and not (reassign_to or force):
        raise ConflictError(f"{pm.label} is used by {len(in_use)} subscription(s). Reassign them or confirm removal.", code="method_in_use",
                            details={"subscriptions": [{"id": s.id, "name": s.name} for s in in_use[:20]], "count": len(in_use)})
    if in_use and reassign_to:
        target = _q(db, user).filter(PaymentMethod.id == reassign_to).first()
        if not target or target.id == pm.id:
            raise AppError("Invalid reassignment target.", code="invalid_payment_method", status_code=400)
        for s in in_use:
            s.payment_method_id = target.id
    elif in_use:
        for s in in_use:
            s.payment_method_id = None
    label = pm.label
    was_default = pm.is_default
    pm.deleted_at = utcnow()
    pm.is_default = False
    pm.is_active = False
    if was_default:
        nxt = _q(db, user).filter(PaymentMethod.id != pm.id).order_by(PaymentMethod.created_at).first()
        if nxt:
            nxt.is_default = True
    record_audit(db, action="WALLET_METHOD_DELETED", resource_type="PAYMENT_METHOD", actor=user, resource_id=pm.id, request=request,
                 metadata={"label": label, "reassigned_to": reassign_to, "affected": len(in_use)})
    db.commit()
    publish("wallet.changed", user_id=user.id, payload={"id": pm.id, "op": "deleted", "affected_subscriptions": len(in_use)})
    if in_use:
        publish("subscription.bulk", user_id=user.id, payload={"action": "payment_method_changed", "count": len(in_use)})
    return Message(message=f"{label} removed." + (f" {len(in_use)} subscription(s) reassigned." if in_use and reassign_to else ""))
