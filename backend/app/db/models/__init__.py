"""
Normalized (3NF) PAY-PULSE schema — 22 tables.

users ─┬─ user_preferences (1:1)
       ├─ refresh_sessions (1:N)          ← device sessions / refresh tokens
       ├─ email_tokens (1:N)              ← verify / reset / email-change (hashed)
       ├─ payment_methods (1:N) ─┬─ payment_bank_details (1:1)
       │                         ├─ payment_card_details (1:1)
       │                         └─ payment_mobile_details (1:1)
       ├─ subscriptions (1:N) ───┬─ categories (N:1)
       │                         ├─ payment_methods (N:1, nullable)
       │                         ├─ subscription_price_history (1:N)
       │                         ├─ billing_events (1:N)
       │                         └─ subscription_shares (1:N) → users
       ├─ budgets (1:N) → categories
       ├─ notifications (1:N)
       ├─ notification_preferences (1:1)
       ├─ security_events (1:N)
       ├─ audit_logs (1:N)  [append-only]
       └─ broadcast_receipts (1:N) → broadcasts
system_settings, currencies, fx_rates
"""
from app.db.models.audit import AuditLog, SecurityEvent  # noqa: F401
from app.db.models.notification import Notification, NotificationPreference  # noqa: F401
from app.db.models.platform import Broadcast, BroadcastReceipt, Currency, FxRate, SystemSetting  # noqa: F401
from app.db.models.subscription import (  # noqa: F401
    BillingEvent,
    Budget,
    Category,
    Subscription,
    SubscriptionPriceHistory,
    SubscriptionShare,
)
from app.db.models.user import EmailToken, RefreshSession, User, UserPreference  # noqa: F401
from app.db.models.wallet import (  # noqa: F401
    PaymentBankDetail,
    PaymentCardDetail,
    PaymentMethod,
    PaymentMobileDetail,
)
