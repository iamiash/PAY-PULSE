"""Report generation: PDF (reportlab), CSV, XLSX (openpyxl), ICS calendar, JSON. Branded, tz-aware, no placeholders."""
from __future__ import annotations

import csv
import io
import json
from datetime import UTC, date, datetime, timedelta
from typing import Any, Dict, List, Tuple
from zoneinfo import ZoneInfo

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import BillingEvent, PaymentMethod, Subscription, User
from app.db.models.subscription import BillingCycle, SubscriptionStatus
from app.services import analytics_service as an
from app.services import settings_service
from app.services.subscription_service import add_cycle, base_query, monthly_cost_of, to_user_currency

PRIMARY = colors.HexColor("#4F46E5")
VIOLET = colors.HexColor("#7C3AED")
INK = colors.HexColor("#0F172A")
MUTED = colors.HexColor("#64748B")
LINE = colors.HexColor("#E2E8F0")
SOFT = colors.HexColor("#F5F3FF")


def _tz(user: User) -> ZoneInfo:
    try:
        return ZoneInfo(user.preference.timezone if user.preference else settings.DEFAULT_TIMEZONE)
    except Exception:
        return ZoneInfo("UTC")


def _now_local(user: User) -> datetime:
    return datetime.now(UTC).astimezone(_tz(user))


def _money(v: float, cur: str) -> str:
    return f"{cur} {v:,.2f}"


# ---------------------------------------------------------------- dataset
def build_dataset(db: Session, user: User, report_type: str = "summary", period: str = "this_month", start: date | None = None, end: date | None = None,
                  status: str | None = None, category_id: int | None = None, subscription_id: int | None = None,
                  payment_kind: str | None = None, currency: str | None = None) -> Dict[str, Any]:
    cur = (currency or (user.preference.currency if user.preference else None) or settings.DEFAULT_CURRENCY).upper()
    p_start, p_end, label = an.period_bounds(period, start, end)
    q = base_query(db, user.id)
    if status and status != "all":
        q = q.filter_by(status=SubscriptionStatus(status))
    if category_id:
        q = q.filter_by(category_id=category_id)
    if subscription_id:
        q = q.filter_by(id=subscription_id)
    if payment_kind and payment_kind != "all":
        kind = {"cards": "card", "card": "card", "bank": "bank", "banks": "bank", "mobile_banking": "mobile", "mobile banking": "mobile", "mobile": "mobile", "mfs": "mobile"}.get(payment_kind.lower())
        if kind:
            q = q.join(PaymentMethod, Subscription.payment_method_id == PaymentMethod.id).filter(PaymentMethod.kind == kind)
    subs = q.order_by("next_billing_date").all()
    conv = lambda a, c: to_user_currency(db, float(a), c, cur)  # noqa: E731
    rows = []
    for s in subs:
        rows.append({
            "id": s.id, "name": s.name, "provider": s.provider or "", "category": s.category.name, "plan": s.plan_type or "", "status": s.status.value,
            "cost": float(s.cost), "currency": s.currency, "cost_converted": round(conv(s.cost, s.currency), 2), "monthly": round(conv(monthly_cost_of(s), s.currency), 2),
            "billing_cycle": s.billing_cycle.value, "purchased_date": s.purchased_date, "next_billing_date": s.next_billing_date, "last_billed_date": s.last_billed_date,
            "payment_method": s.payment_method.label if s.payment_method else "", "payment_masked": s.payment_method.masked_identifier if s.payment_method else "",
            "account_email": s.associated_email or "", "auto_renewal": s.auto_renewal, "is_trial": s.is_trial, "trial_end": s.trial_end_date,
            "total_paid": round(sum(conv(e.amount, e.currency) for e in s.billing_events if e.event_type in an.PAID), 2), "notes": s.notes or "",
        })
    eq = db.query(BillingEvent).filter(BillingEvent.user_id == user.id, BillingEvent.billed_on >= p_start, BillingEvent.billed_on <= p_end)
    if subscription_id:
        eq = eq.filter_by(subscription_id=subscription_id)
    events = eq.order_by(BillingEvent.billed_on.desc()).all()
    tx: List[Dict[str, Any]] = [{"date": e.billed_on, "subscription": e.subscription.name if e.subscription else "", "type": e.event_type.value, "amount": float(e.amount), "currency": e.currency,
           "converted": round(conv(e.amount, e.currency), 2), "source": e.source, "note": e.note or "", "payment": e.subscription.payment_method.label if e.subscription and e.subscription.payment_method else ""} for e in events]
    analytics = an.user_analytics(db, user, period, start, end)
    live = [r for r in rows if r["status"] in ("ACTIVE", "TRIAL")]
    upcoming = sorted([r for r in live if r["next_billing_date"] <= p_end + timedelta(days=30)], key=lambda r: r["next_billing_date"])[:15]
    return {"report_type": report_type, "period": label, "start": p_start, "end": p_end, "currency": cur, "generated_at": _now_local(user), "user": user,
            "subscriptions": rows, "transactions": tx, "analytics": analytics, "upcoming": upcoming,
            "totals": {"count": len(rows), "active": len(live), "monthly": round(sum(r["monthly"] for r in live), 2), "yearly": round(sum(r["monthly"] for r in live) * 12, 2),
                       "period_spend": round(sum(float(t["converted"]) for t in tx if str(t["type"]) in {event.value for event in an.PAID}), 2)}}


# -------------------------------------------------------------------- PDF
def render_pdf(ds: Dict[str, Any], db: Session) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=18 * mm, bottomMargin=16 * mm,
                            title=f"PAY-PULSE {ds['report_type'].title()} Report", author=settings_service.get(db, "platform.name"))
    ss = getSampleStyleSheet()
    h1 = ParagraphStyle("h1", parent=ss["Title"], fontName="Helvetica-Bold", fontSize=20, textColor=INK, alignment=0, spaceAfter=2)
    sub = ParagraphStyle("sub", parent=ss["Normal"], fontSize=9, textColor=MUTED)
    h2 = ParagraphStyle("h2", parent=ss["Heading2"], fontSize=12.5, textColor=PRIMARY, spaceBefore=10, spaceAfter=4)
    body = ParagraphStyle("b", parent=ss["Normal"], fontSize=8.6, leading=11, textColor=INK)
    right = ParagraphStyle("r", parent=body, alignment=TA_RIGHT)
    small = ParagraphStyle("s", parent=body, fontSize=7.5, textColor=MUTED)
    u: User = ds["user"]
    cur = ds["currency"]
    platform = settings_service.get(db, "platform.name")
    el: List[Any] = []

    el.append(Paragraph(f"{platform} · {ds['report_type'].title()} Report", h1))
    el.append(Paragraph(f"{u.full_name} &nbsp;·&nbsp; {u.public_id} &nbsp;·&nbsp; {u.email}<br/>Period: <b>{ds['period']}</b> ({ds['start']:%d %b %Y} – {ds['end']:%d %b %Y}) &nbsp;·&nbsp; Generated {ds['generated_at']:%d %b %Y, %H:%M %Z}", sub))
    el.append(Spacer(1, 6))
    el.append(HRFlowable(width="100%", thickness=1.2, color=PRIMARY))

    # KPI strip
    k = ds["analytics"]["kpis"]
    kpis = [("Spent this period", _money(k["spent_in_period"], cur)), ("Monthly commitment", _money(k["monthly_commitment"], cur)),
            ("Yearly projection", _money(k["yearly_projection"], cur)), ("Active subscriptions", str(k["active_count"])),
            ("Avg / subscription", _money(k["avg_per_subscription"], cur)), ("Lifetime spend", _money(k["lifetime_spend"], cur))]
    t = Table([[Paragraph(f"<font size=7 color='#64748B'>{a}</font><br/><font size=11><b>{b}</b></font>", body) for a, b in kpis[:3]],
               [Paragraph(f"<font size=7 color='#64748B'>{a}</font><br/><font size=11><b>{b}</b></font>", body) for a, b in kpis[3:]]], colWidths=[59 * mm] * 3)
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, -1), SOFT), ("BOX", (0, 0), (-1, -1), 0.6, LINE), ("INNERGRID", (0, 0), (-1, -1), 0.4, LINE),
                           ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 7), ("LEFTPADDING", (0, 0), (-1, -1), 8)]))
    el += [Spacer(1, 8), t]

    def table(head, data, widths, money_cols=()):
        rows = [[Paragraph(f"<b>{h}</b>", body) for h in head]]
        for r in data:
            rows.append([Paragraph(str(c), right if i in money_cols else body) for i, c in enumerate(r)])
        tt = Table(rows, colWidths=widths, repeatRows=1)
        tt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), PRIMARY), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("LINEBELOW", (0, 0), (-1, -1), 0.3, LINE),
                                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAFAFF")]), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        # header text color white
        for i in range(len(head)):
            rows[0][i] = Paragraph(f"<font color='white'><b>{head[i]}</b></font>", body)
        tt = Table(rows, colWidths=widths, repeatRows=1)
        tt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), PRIMARY), ("LINEBELOW", (0, 0), (-1, -1), 0.3, LINE),
                                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAFAFF")]), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                                ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)]))
        return tt

    # Category breakdown
    cats = ds["analytics"]["spending_by_category"]
    if cats:
        el.append(Paragraph("Spending by category (monthly)", h2))
        el.append(table(["Category", "Subscriptions", "Monthly", "Share"], [[c["category"], c["count"], _money(c["amount"], cur), f"{c['percentage']}%"] for c in cats], [70 * mm, 30 * mm, 45 * mm, 32 * mm], (2, 3)))

    if ds["report_type"] in ("summary", "subscriptions", "full"):
        el.append(Paragraph(f"Subscriptions ({len(ds['subscriptions'])})", h2))
        data = [[r["name"] + (f"<br/><font size=7 color='#64748B'>{r['provider']}</font>" if r["provider"] else ""), r["category"], r["status"].title(), r["billing_cycle"].title(),
                 _money(r["cost"], r["currency"]), _money(r["monthly"], cur), f"{r['next_billing_date']:%d %b %Y}", r["payment_method"] or "—"] for r in ds["subscriptions"]]
        el.append(table(["Service", "Category", "Status", "Cycle", "Price", "Monthly", "Next bill", "Payment"], data or [["No subscriptions in this view", "", "", "", "", "", "", ""]],
                        [38 * mm, 24 * mm, 17 * mm, 18 * mm, 24 * mm, 24 * mm, 20 * mm, 12 * mm], (4, 5)))

    if ds["report_type"] in ("transactions", "full", "summary"):
        el.append(Paragraph(f"Billing activity — {ds['period']} ({len(ds['transactions'])})", h2))
        data = [[f"{t['date']:%d %b %Y}", t["subscription"], t["type"].replace("_", " ").title(), _money(t["amount"], t["currency"]), _money(t["converted"], cur), t["payment"] or "—"] for t in ds["transactions"][:120]]
        el.append(table(["Date", "Subscription", "Type", "Amount", f"In {cur}", "Payment"], data or [["No billing activity in this period", "", "", "", "", ""]], [24 * mm, 50 * mm, 28 * mm, 28 * mm, 28 * mm, 19 * mm], (3, 4)))
        el.append(Paragraph(f"Period total: <b>{_money(ds['totals']['period_spend'], cur)}</b>", right))

    if ds["upcoming"]:
        el.append(Paragraph("Upcoming renewals (next 30 days)", h2))
        el.append(table(["Date", "Subscription", "Amount", "Payment", "Auto-renew"], [[f"{r['next_billing_date']:%a, %d %b %Y}", r["name"], _money(r["cost"], r["currency"]), r["payment_method"] or "—", "Yes" if r["auto_renewal"] else "No"] for r in ds["upcoming"]],
                        [32 * mm, 60 * mm, 32 * mm, 35 * mm, 18 * mm], (2,)))

    tips = ds["analytics"]["highlights"]
    if tips.get("most_expensive"):
        el.append(Paragraph("Highlights", h2))
        lines = [f"• Most expensive: <b>{tips['most_expensive']['name']}</b> at {_money(tips['most_expensive']['monthly'], cur)}/month ({tips['most_expensive']['category']})."]
        if tips.get("cheapest"):
            lines.append(f"• Cheapest: <b>{tips['cheapest']['name']}</b> at {_money(tips['cheapest']['monthly'], cur)}/month.")
        if tips.get("longest_running"):
            lines.append(f"• Longest running: <b>{tips['longest_running']['name']}</b> since {tips['longest_running']['since']:%b %Y} ({tips['longest_running']['months']} months).")
        for p in tips.get("recent_price_increases", []):
            lines.append(f"• Price increase: <b>{p['name']}</b> {p['old']:,.2f} → {p['new']:,.2f} on {p['date']:%d %b %Y}.")
        el.append(Paragraph("<br/>".join(lines), body))

    el += [Spacer(1, 10), HRFlowable(width="100%", thickness=0.5, color=LINE),
           Paragraph(f"Amounts converted to {cur} using the latest stored FX rates. Payment identifiers are masked. {platform} never stores full card data unencrypted.", small)]

    def footer(canvas, d):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(16 * mm, 9 * mm, f"{platform} · {u.public_id} · Confidential")
        canvas.drawRightString(A4[0] - 16 * mm, 9 * mm, f"Page {d.page}")
        canvas.setFillColor(PRIMARY)
        canvas.rect(0, A4[1] - 4 * mm, A4[0], 4 * mm, stroke=0, fill=1)
        canvas.restoreState()

    doc.build(el, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()


# -------------------------------------------------------------------- CSV
_SUB_COLS = ["id", "name", "provider", "category", "plan", "status", "cost", "currency", "cost_converted", "monthly", "billing_cycle", "purchased_date", "next_billing_date",
             "last_billed_date", "payment_method", "payment_masked", "account_email", "auto_renewal", "is_trial", "trial_end", "total_paid", "notes"]
_TX_COLS = ["date", "subscription", "type", "amount", "currency", "converted", "payment", "source", "note"]


def render_csv(ds: Dict[str, Any]) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)
    if ds["report_type"] == "transactions":
        w.writerow(_TX_COLS)
        for t in ds["transactions"]:
            w.writerow([t[c] for c in _TX_COLS])
    else:
        w.writerow(_SUB_COLS)
        for r in ds["subscriptions"]:
            w.writerow([r[c] for c in _SUB_COLS])
    return ("\ufeff" + out.getvalue()).encode("utf-8")


# ------------------------------------------------------------------- XLSX
def render_xlsx(ds: Dict[str, Any]) -> bytes:
    wb = Workbook()
    head_fill = PatternFill("solid", fgColor="4F46E5")
    head_font = Font(bold=True, color="FFFFFF")
    thin = Side(style="thin", color="E2E8F0")

    def sheet(ws, cols, rows, money_idx=()):
        ws.append([c.replace("_", " ").title() for c in cols])
        for c in ws[1]:
            c.fill, c.font, c.alignment = head_fill, head_font, Alignment(vertical="center")
        for r in rows:
            ws.append([r[c] for c in cols])
        for i, col in enumerate(cols, 1):
            width = max(12, min(48, max((len(str(r[col])) for r in rows), default=10) + 2))
            ws.column_dimensions[get_column_letter(i)].width = width
        for row in ws.iter_rows(min_row=2):
            for c in row:
                c.border = Border(bottom=thin)
                if c.column - 1 in money_idx:
                    c.number_format = "#,##0.00"
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = ws.dimensions

    ws = wb.active
    if ws is None:
        ws = wb.create_sheet("Summary")
    else:
        ws.title = "Summary"
    k = ds["analytics"]["kpis"]
    ws.append(["PAY-PULSE report", ds["report_type"].title()])
    ws.append(["User", f"{ds['user'].full_name} ({ds['user'].public_id})"])
    ws.append(["Period", f"{ds['period']} ({ds['start']} – {ds['end']})"])
    ws.append(["Generated", ds["generated_at"].strftime("%Y-%m-%d %H:%M %Z")])
    ws.append(["Currency", ds["currency"]])
    ws.append([])
    for label, key in [("Spent in period", "spent_in_period"), ("Monthly commitment", "monthly_commitment"), ("Yearly projection", "yearly_projection"),
                       ("Active subscriptions", "active_count"), ("Trials", "trial_count"), ("Lifetime spend", "lifetime_spend"), ("Daily burn", "daily_burn")]:
        ws.append([label, k[key]])
    ws.append([])
    ws.append(["Category", "Count", "Monthly", "Share %"])
    for c in ds["analytics"]["spending_by_category"]:
        ws.append([c["category"], c["count"], c["amount"], c["percentage"]])
    ws.column_dimensions["A"].width = 26
    ws.column_dimensions["B"].width = 40
    for c in ws["A"]:
        c.font = Font(bold=True)
    sheet(wb.create_sheet("Subscriptions"), _SUB_COLS, ds["subscriptions"], (6, 8, 9, 20))
    sheet(wb.create_sheet("Transactions"), _TX_COLS, ds["transactions"], (3, 5))
    ws3 = wb.create_sheet("Trend")
    ws3.append(["Month", "Spent", "Forecast"])
    for p in ds["analytics"]["spending_trend"]:
        ws3.append([p["label"], p["amount"], None])
    for p in ds["analytics"]["forecast"]:
        ws3.append([p["label"], None, p["amount"]])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


# -------------------------------------------------------------------- ICS
def render_ics(db: Session, user: User, months_ahead: int = 12) -> bytes:
    tzname = user.preference.timezone if user.preference else settings.DEFAULT_TIMEZONE
    horizon = date.today() + timedelta(days=30 * months_ahead)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", f"PRODID:-//{settings_service.get(db, 'platform.name')}//Renewals//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
             f"X-WR-CALNAME:{settings_service.get(db, 'platform.name')} renewals", f"X-WR-TIMEZONE:{tzname}"]
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    for s in base_query(db, user.id).filter_by().all():
        if s.status not in (SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL):
            continue
        d = s.next_billing_date
        n = 0
        while d <= horizon and n < 60:
            uid = f"sub-{s.id}-{d.isoformat()}@paypulse"
            summ = f"{s.name} renewal — {s.currency} {float(s.cost):,.2f}".replace(",", "\\,")
            desc = f"Category: {s.category.name}\\nCycle: {s.billing_cycle.value.title()}\\nPayment: {s.payment_method.label if s.payment_method else 'Unassigned'}"
            lines += ["BEGIN:VEVENT", f"UID:{uid}", f"DTSTAMP:{stamp}", f"DTSTART;VALUE=DATE:{d:%Y%m%d}", f"DTEND;VALUE=DATE:{(d + timedelta(days=1)):%Y%m%d}",
                      f"SUMMARY:{summ}", f"DESCRIPTION:{desc}", f"CATEGORIES:{s.category.name}", "TRANSP:TRANSPARENT",
                      "BEGIN:VALARM", "TRIGGER:-P3D", "ACTION:DISPLAY", f"DESCRIPTION:{s.name} renews in 3 days", "END:VALARM", "END:VEVENT"]
            if s.billing_cycle == BillingCycle.ONE_TIME:
                break
            d = add_cycle(d, s.billing_cycle)
            n += 1
    lines.append("END:VCALENDAR")
    return ("\r\n".join(lines) + "\r\n").encode("utf-8")


def render_json(ds: Dict[str, Any]) -> bytes:
    def default(o):
        if isinstance(o, (datetime, date)):
            return o.isoformat()
        if isinstance(o, User):
            return {"user_id": o.public_id, "full_name": o.full_name, "email": o.email}
        return str(o)
    return json.dumps({k: v for k, v in ds.items()}, default=default, indent=2).encode("utf-8")


def render(db: Session, ds: Dict[str, Any], fmt: str) -> Tuple[bytes, str, str]:
    fmt = fmt.lower()
    stem = f"paypulse-{ds['report_type']}-{ds['user'].public_id}-{ds['generated_at']:%Y%m%d-%H%M}"
    if fmt == "pdf":
        return render_pdf(ds, db), "application/pdf", f"{stem}.pdf"
    if fmt == "csv":
        return render_csv(ds), "text/csv; charset=utf-8", f"{stem}.csv"
    if fmt in ("xlsx", "excel"):
        return render_xlsx(ds), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", f"{stem}.xlsx"
    if fmt == "json":
        return render_json(ds), "application/json", f"{stem}.json"
    raise ValueError("Unsupported format")