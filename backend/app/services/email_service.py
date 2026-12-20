"""
E-mail delivery. Real SMTP when configured; otherwise writes a viewable HTML file to the
dev "outbox" (visible in Admin → System Health → Outbox) and returns delivery="outbox".
Never lies about delivery.
"""
from __future__ import annotations

import html
import json
import logging
import smtplib
import ssl
from dataclasses import dataclass
from datetime import UTC, datetime
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from pathlib import Path
from typing import Dict, List

from app.core.config import settings

log = logging.getLogger("paypulse.email")


@dataclass
class EmailResult:
    ok: bool
    delivery: str  # smtp | outbox | failed
    detail: str = ""


def _layout(title: str, preheader: str, body_html: str, cta_label: str | None = None, cta_url: str | None = None) -> str:
    cta = (
        f"""<tr><td align="center" style="padding:28px 0 8px">
        <a href="{cta_url}" style="display:inline-block;background:linear-gradient(135deg,#6366F1,#8B5CF6);color:#fff;text-decoration:none;
        font-weight:700;font-size:15px;padding:14px 32px;border-radius:12px;letter-spacing:.2px">{html.escape(cta_label)}</a></td></tr>"""
        if cta_label and cta_url
        else ""
    )
    return f"""<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>{html.escape(title)}</title></head>
<body style="margin:0;padding:0;background:#0B0F1A;font-family:Inter,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0">{html.escape(preheader)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0B0F1A;padding:40px 16px">
<tr><td align="center">
<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#111827;border:1px solid rgba(139,92,246,.25);border-radius:20px;overflow:hidden">
<tr><td style="padding:28px 36px 8px;text-align:center">
  <div style="font-size:26px;font-weight:800;letter-spacing:-.5px;background:linear-gradient(135deg,#818CF8,#C084FC);-webkit-background-clip:text;color:#A78BFA">PAY-PULSE</div>
  <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#6B7280;margin-top:2px">Subscription Intelligence</div>
</td></tr>
<tr><td style="padding:8px 36px 0"><div style="height:1px;background:linear-gradient(90deg,transparent,rgba(139,92,246,.5),transparent)"></div></td></tr>
<tr><td style="padding:24px 36px 8px;color:#E5E7EB;font-size:15px;line-height:1.65">{body_html}</td></tr>
{cta}
<tr><td style="padding:20px 36px 32px;color:#6B7280;font-size:12px;line-height:1.6;text-align:center">
  This message was sent by PAY-PULSE. If you did not expect it, you can safely ignore it.<br>
  © {datetime.now().year} PAY-PULSE · <a href="{settings.FRONTEND_URL}" style="color:#818CF8;text-decoration:none">{settings.FRONTEND_URL}</a>
</td></tr>
</table></td></tr></table></body></html>"""


class EmailService:
    def __init__(self) -> None:
        self.outbox = Path(settings.EMAIL_OUTBOX_DIR)
        self.outbox.mkdir(parents=True, exist_ok=True)
        self.sent_count = 0
        self.failed_count = 0
        self.last_error: str | None = None

    # ------------------------------------------------------------ transport
    def _send(self, to: str, subject: str, html_body: str, text_body: str | None = None) -> EmailResult:
        if not settings.email_configured:
            return self._write_outbox(to, subject, html_body)
        try:
            msg = MIMEMultipart("alternative")
            msg["Subject"] = subject
            msg["From"] = f"{settings.SMTP_FROM_NAME} <{settings.SMTP_FROM_EMAIL}>"
            msg["To"] = to
            msg.attach(MIMEText(text_body or "Please view this e-mail in an HTML-capable client.", "plain"))
            msg.attach(MIMEText(html_body, "html"))
            context = ssl.create_default_context()
            if settings.SMTP_PORT == 465:
                with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, context=context, timeout=15) as s:
                    s.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                    s.sendmail(settings.SMTP_FROM_EMAIL, [to], msg.as_string())
            else:
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as s:
                    if settings.SMTP_USE_TLS:
                        s.starttls(context=context)
                    s.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
                    s.sendmail(settings.SMTP_FROM_EMAIL, [to], msg.as_string())
            self.sent_count += 1
            return EmailResult(True, "smtp")
        except Exception as exc:  # pragma: no cover
            self.failed_count += 1
            self.last_error = str(exc)[:300]
            log.error("SMTP delivery failed to %s: %s", to, exc)
            # keep a copy so nothing is lost
            self._write_outbox(to, subject, html_body, failed=True)
            return EmailResult(False, "failed", self.last_error)

    def _write_outbox(self, to: str, subject: str, html_body: str, failed: bool = False) -> EmailResult:
        """Persist an outbox entry with metadata only.

        Outbound mail routinely carries single-use reset/verification tokens, OTPs
        and temporary passwords; the on-disk copy (Admin -> System Health ->
        Outbox) must never become an alternate secret store, so the rendered
        body is withheld. Full bodies are only delivered over SMTP.
        """
        ts = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
        safe_to = "".join(c if c.isalnum() else "_" for c in to)[:40]
        name = f"{ts}_{'FAILED_' if failed else ''}{safe_to}.html"
        preview = (
            "<!doctype html><html><head><meta charset=\"utf-8\"><title>"
            + html.escape(subject)
            + "</title></head><body style=\"font-family:sans-serif;background:#0b1220;color:#e2e8f0;padding:24px\">"
            + f"<h2 style=\"margin:0 0 8px\">{html.escape(subject)}</h2>"
            + f"<p style=\"margin:0 0 4px\">To: {html.escape(to)}</p>"
            + f"<p style=\"margin:0 0 16px;color:#94a3b8\">Captured {ts} (failed={failed})</p>"
            + "<p style=\"border:1px solid #334155;padding:12px;border-radius:8px\">"
            + "Message body withheld from the outbox: outbound mail may contain "
            + "single-use tokens, one-time codes or temporary passwords. "
            + "Full bodies are only delivered over SMTP.</p></body></html>"
        )
        (self.outbox / name).write_text(preview, encoding="utf-8")
        meta = {"to": to, "subject": subject, "at": ts, "failed": failed, "template": "redacted"}
        (self.outbox / (name + ".json")).write_text(json.dumps(meta), encoding="utf-8")
        log.info("[OUTBOX] %s → %s (%s)", subject, to, name)
        return EmailResult(True, "outbox", name)

    # -------------------------------------------------------------- outbox
    def list_outbox(self, limit: int = 50) -> List[Dict]:
        items = []
        for meta in sorted(self.outbox.glob("*.json"), reverse=True)[:limit]:
            try:
                d = json.loads(meta.read_text())
                d["file"] = meta.name[:-5]
                items.append(d)
            except Exception:
                continue
        return items

    def read_outbox(self, name: str) -> str | None:
        p = self.outbox / name
        if p.exists() and p.suffix == ".html" and p.resolve().parent == self.outbox.resolve():
            return p.read_text(encoding="utf-8")
        return None

    def clear_outbox(self) -> int:
        n = 0
        for p in self.outbox.glob("*"):
            p.unlink(missing_ok=True)
            n += 1
        return n

    # ------------------------------------------------------------ templates
    def send_welcome(self, to: str, full_name: str, public_id: str, verify_token: str, otp: str) -> EmailResult:
        url = f"{settings.FRONTEND_URL}/verify-email?token={verify_token}"
        body = f"""<h2 style="margin:0 0 8px;font-size:20px;color:#fff">Welcome, {html.escape(full_name)}!</h2>
<p>Your PAY-PULSE account is ready. Sign in with your permanent <b>User ID</b> or your e-mail address.</p>
<div style="margin:18px 0;padding:18px;border-radius:14px;background:#0B0F1A;border:1px dashed rgba(129,140,248,.5);text-align:center">
  <div style="font-size:11px;letter-spacing:2px;color:#9CA3AF;text-transform:uppercase">Your User ID</div>
  <div style="font-family:'JetBrains Mono',Menlo,Consolas,monospace;font-size:26px;font-weight:800;color:#A5B4FC;letter-spacing:3px;margin-top:6px">{public_id}</div>
</div>
<div style="margin:18px 0;padding:18px;border-radius:14px;background:#0B0F1A;border:1px solid rgba(165,180,252,.45);text-align:center">
  <div style="font-size:11px;letter-spacing:2px;color:#9CA3AF;text-transform:uppercase">Verification code</div>
  <div style="font-family:'JetBrains Mono',Menlo,Consolas,monospace;font-size:30px;font-weight:800;color:#A5B4FC;letter-spacing:10px;margin-top:6px">{otp}</div>
</div>
<p>Enter this code on the verification page - or use the button below to verify in one click.</p>
<p>Please verify your e-mail within {settings.EMAIL_VERIFY_TOKEN_HOURS} hours to unlock reminders and reports.</p>"""
        return self._send(to, "Welcome to PAY-PULSE — your User ID inside", _layout("Welcome", f"Your User ID is {public_id}", body, "Verify e-mail", url))

    def send_verification(self, to: str, full_name: str, verify_token: str, otp: str) -> EmailResult:
        url = f"{settings.FRONTEND_URL}/verify-email?token={verify_token}"
        body = f"""<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Verify your e-mail</h2><p>Hi {html.escape(full_name)}, confirm this address to secure your PAY-PULSE account.</p>
<div style='margin:18px 0;padding:18px;border-radius:14px;background:#0B0F1A;border:1px solid rgba(165,180,252,.45);text-align:center'>
  <div style='font-size:11px;letter-spacing:2px;color:#9CA3AF;text-transform:uppercase'>Verification code</div>
  <div style="font-family:'JetBrains Mono',Menlo,Consolas,monospace;font-size:30px;font-weight:800;color:#A5B4FC;letter-spacing:10px;margin-top:6px">{otp}</div>
</div>"""
        return self._send(to, "Verify your PAY-PULSE e-mail", _layout("Verify", "Confirm your e-mail", body, "Verify e-mail", url))

    def send_user_id_reminder(self, to: str, full_name: str, public_id: str) -> EmailResult:
        body = f"""<h2 style="margin:0 0 8px;font-size:20px;color:#fff">Your User ID</h2><p>Hi {html.escape(full_name)}, as requested:</p>
<div style="margin:18px 0;padding:18px;border-radius:14px;background:#0B0F1A;text-align:center;font-family:Menlo,Consolas,monospace;font-size:24px;font-weight:800;color:#A5B4FC;letter-spacing:3px">{public_id}</div>"""
        return self._send(to, "Your PAY-PULSE User ID", _layout("User ID", public_id, body, "Sign in", f"{settings.FRONTEND_URL}/login"))

    def send_password_reset(self, to: str, full_name: str, token: str) -> EmailResult:
        url = f"{settings.FRONTEND_URL}/reset-password?token={token}"
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Reset your password</h2><p>Hi {html.escape(full_name)}, we received a request to reset your password. This link expires in {int(settings.PASSWORD_RESET_TOKEN_HOURS * 60)} minutes.</p><p>If you didn't request this, ignore this e-mail — your password won't change.</p>"
        return self._send(to, "Reset your PAY-PULSE password", _layout("Reset password", "Password reset link", body, "Choose a new password", url))

    def send_password_changed(self, to: str, full_name: str, ip: str | None) -> EmailResult:
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Password changed</h2><p>Hi {html.escape(full_name)}, your password was just changed{(' from IP ' + html.escape(ip)) if ip else ''}. If this wasn't you, reset it immediately and contact support.</p>"
        return self._send(to, "Your PAY-PULSE password was changed", _layout("Security", "Password changed", body, "Review sessions", f"{settings.FRONTEND_URL}/settings?tab=sessions"))

    def send_email_change(self, to_new: str, full_name: str, token: str) -> EmailResult:
        url = f"{settings.FRONTEND_URL}/verify-email?token={token}"
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Confirm your new e-mail</h2><p>Hi {html.escape(full_name)}, click below to confirm this address as your new PAY-PULSE login e-mail.</p>"
        return self._send(to_new, "Confirm your new PAY-PULSE e-mail", _layout("Confirm e-mail", "Confirm new e-mail", body, "Confirm", url))

    def send_renewal_reminder(self, to: str, full_name: str, sub_name: str, amount: str, days: int, when: str, sub_id: int) -> EmailResult:
        phrase = "today" if days == 0 else ("tomorrow" if days == 1 else f"in {days} days")
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>{html.escape(sub_name)} renews {phrase}</h2><p>Hi {html.escape(full_name)}, <b>{html.escape(amount)}</b> will be charged on <b>{when}</b>.</p>"
        return self._send(to, f"Reminder: {sub_name} renews {phrase}", _layout("Renewal", f"{sub_name} renews {phrase}", body, "View subscription", f"{settings.FRONTEND_URL}/subscriptions/{sub_id}"))

    def send_budget_alert(self, to: str, full_name: str, label: str, used_pct: float, spent: str, limit: str) -> EmailResult:
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Budget alert: {html.escape(label)}</h2><p>Hi {html.escape(full_name)}, you've used <b>{used_pct:.0f}%</b> of your budget ({html.escape(spent)} of {html.escape(limit)}).</p>"
        return self._send(to, f"Budget alert — {label} at {used_pct:.0f}%", _layout("Budget", "Budget threshold reached", body, "Open budgets", f"{settings.FRONTEND_URL}/budgets"))

    def send_monthly_digest(self, to: str, full_name: str, month_label: str, rows: List[Dict], total: str, upcoming: List[Dict]) -> EmailResult:
        tr = "".join(
            f"<tr><td style='padding:8px 0;border-bottom:1px solid #1F2937'>{html.escape(r['name'])}</td><td align='right' style='padding:8px 0;border-bottom:1px solid #1F2937;font-family:Menlo,monospace'>{html.escape(r['amount'])}</td></tr>"
            for r in rows[:15]
        )
        up = "".join(f"<li>{html.escape(u['name'])} — {html.escape(u['when'])} ({html.escape(u['amount'])})</li>" for u in upcoming[:8])
        body = f"""<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Your {html.escape(month_label)} summary</h2>
<p>Hi {html.escape(full_name)}, here's what you spent on subscriptions.</p>
<table width="100%" style="font-size:14px;color:#E5E7EB;border-collapse:collapse">{tr}
<tr><td style="padding:12px 0;font-weight:700">Total</td><td align="right" style="padding:12px 0;font-weight:800;font-family:Menlo,monospace;color:#A5B4FC">{html.escape(total)}</td></tr></table>
{'<p style="margin-top:18px"><b>Coming up next:</b></p><ul>' + up + '</ul>' if up else ''}"""
        return self._send(to, f"PAY-PULSE — {month_label} spending summary", _layout("Digest", f"{month_label} summary", body, "Open analytics", f"{settings.FRONTEND_URL}/analytics"))

    def send_account_status(self, to: str, full_name: str, status: str, reason: str | None) -> EmailResult:
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Account status update</h2><p>Hi {html.escape(full_name)}, your account status is now <b>{html.escape(status)}</b>.{(' Reason: ' + html.escape(reason)) if reason else ''}</p><p>Contact support if you believe this is a mistake.</p>"
        return self._send(to, f"PAY-PULSE account {status.lower()}", _layout("Account", "Account status changed", body))

    def send_admin_temp_password(self, to: str, full_name: str, public_id: str, temp_password: str) -> EmailResult:
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>Your account was created</h2><p>Hi {html.escape(full_name)}, an administrator created your PAY-PULSE account.</p><p>User ID: <b style='font-family:Menlo,monospace'>{public_id}</b><br>Temporary password: <b style='font-family:Menlo,monospace'>{html.escape(temp_password)}</b></p><p>You'll be asked to set a new password on first sign-in.</p>"
        return self._send(to, "Your PAY-PULSE account", _layout("Account created", "Sign-in details", body, "Sign in", f"{settings.FRONTEND_URL}/login"))

    def send_broadcast(self, to: str, full_name: str, title: str, message: str, action_url: str | None) -> EmailResult:
        body = f"<h2 style='margin:0 0 8px;font-size:20px;color:#fff'>{html.escape(title)}</h2><p>Hi {html.escape(full_name)},</p><p>{html.escape(message).replace(chr(10), '<br>')}</p>"
        return self._send(to, f"PAY-PULSE: {title}", _layout(title, title, body, "Open PAY-PULSE" if action_url else None, action_url))


email_service = EmailService()
