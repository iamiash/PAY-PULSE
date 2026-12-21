import pytest

from app.api.v1.endpoints.admin.users import _guard_target
from app.core.exceptions import ForbiddenError
from app.db.models.user import User, UserRole


def test_guard_target_peer_admin_rule():
    admin_actor = User(id=101, role=UserRole.ADMIN)
    admin_target = User(id=102, role=UserRole.ADMIN)
    with pytest.raises(ForbiddenError):
        _guard_target(admin_actor, admin_target)
    # a super-admin may act on administrators
    _guard_target(User(id=103, role=UserRole.SUPER_ADMIN), admin_target)
    # nobody acts on themselves, regardless of role
    with pytest.raises(ForbiddenError):
        _guard_target(admin_actor, admin_actor)


def test_user_cannot_access_admin(client, user):
    assert client.get("/api/v1/admin/users", headers=user["headers"]).status_code == 403


def test_admin_dashboard_endpoints(client, admin):
    h = admin["headers"]
    for path in ("/dashboard/metrics", "/dashboard/charts", "/dashboard/activity", "/analytics", "/users", "/subscriptions", "/wallet", "/wallet/summary",
                 "/security/metrics", "/security/events", "/security/sessions", "/audit-logs", "/audit-logs/facets", "/settings", "/broadcasts", "/health", "/categories"):
        r = client.get(f"/api/v1/admin{path}", headers=h)
        assert r.status_code == 200, (path, r.text)


def test_admin_full_user_drilldown(client, admin, user):
    h = admin["headers"]
    users = client.get("/api/v1/admin/users?q=Test", headers=h).json()["items"]
    uid = users[0]["id"]
    d = client.get(f"/api/v1/admin/users/{uid}", headers=h).json()
    assert {"user", "stats", "subscriptions", "payment_methods", "sessions", "recent_notifications", "recent_audit", "security_events", "budgets"} <= set(d)
    assert d["subscriptions"] and d["payment_methods"]
    for sub in ("subscriptions", "wallet", "notifications", "analytics", "audit", "security", "sessions"):
        assert client.get(f"/api/v1/admin/users/{uid}/{sub}", headers=h).status_code == 200, sub


def test_admin_actions_audit_and_force_logout(client, admin, user):
    h = admin["headers"]
    uid = client.get("/api/v1/admin/users?q=Test", headers=h).json()["items"][0]["id"]
    assert client.get("/api/v1/auth/me", headers=user["headers"]).status_code == 200
    r = client.post(f"/api/v1/admin/users/{uid}/action", json={"action": "FORCE_LOGOUT"}, headers=h)
    assert r.status_code == 200
    assert client.get("/api/v1/auth/me", headers=user["headers"]).status_code == 401  # session really revoked
    logs = client.get("/api/v1/admin/audit-logs?action=FORCE_LOGOUT", headers=h).json()
    assert logs["meta"]["total"] >= 1
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "Str0ng!Pass2026"})
    user["headers"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    from tests.conftest import refresh_cookie_value
    user["refresh"] = refresh_cookie_value(client)
    # suspend blocks login
    client.post(f"/api/v1/admin/users/{uid}/action", json={"action": "SUSPEND", "reason": "test"}, headers=h)
    assert client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "Str0ng!Pass2026"}).status_code in (401, 403)
    client.post(f"/api/v1/admin/users/{uid}/action", json={"action": "UNSUSPEND"}, headers=h)
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "Str0ng!Pass2026"})
    assert r.status_code == 200
    user["headers"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    from tests.conftest import refresh_cookie_value
    user["refresh"] = refresh_cookie_value(client)


def test_admin_cannot_act_on_self(client, admin):
    h = admin["headers"]
    me = client.get("/api/v1/auth/me", headers=h).json()["id"]
    assert client.post(f"/api/v1/admin/users/{me}/action", json={"action": "SUSPEND"}, headers=h).status_code == 403


def test_system_settings_dynamic(client, admin):
    h = admin["headers"]
    r = client.patch("/api/v1/admin/settings", json={"values": {"ui.announcement_banner": "Maintenance tonight", "platform.name": "PayPulse QA"}}, headers=h)
    assert r.status_code == 200
    pub = client.get("/api/v1/public/settings").json()
    assert pub["ui.announcement_banner"] == "Maintenance tonight" and pub["platform.name"] == "PayPulse QA"
    client.patch("/api/v1/admin/settings", json={"values": {"ui.announcement_banner": "", "platform.name": "PayPulse"}}, headers=h)


def test_maintenance_mode_blocks_users_not_admins(client, admin, user):
    h = admin["headers"]
    client.patch("/api/v1/admin/settings", json={"values": {"platform.maintenance_mode": True}}, headers=h)
    try:
        assert client.get("/api/v1/subscriptions", headers=user["headers"]).status_code == 503
        assert client.get("/api/v1/admin/users", headers=h).status_code == 200
    finally:
        client.patch("/api/v1/admin/settings", json={"values": {"platform.maintenance_mode": False}}, headers=h)


def test_categories_crud_propagates(client, admin, user):
    h = admin["headers"]
    r = client.post("/api/v1/admin/categories", json={"name": "QA Category", "color_hex": "#123456", "icon": "flask"}, headers=h)
    assert r.status_code == 201
    cid = r.json()["id"]
    assert any(c["id"] == cid for c in client.get("/api/v1/subscriptions/categories", headers=user["headers"]).json())
    assert client.patch(f"/api/v1/admin/categories/{cid}", json={"is_active": False}, headers=h).status_code == 200
    assert not any(c["id"] == cid for c in client.get("/api/v1/subscriptions/categories", headers=user["headers"]).json())
    assert client.delete(f"/api/v1/admin/categories/{cid}", headers=h).status_code == 200
    assert client.delete("/api/v1/admin/categories/1", headers=h).status_code == 403  # system category


def test_broadcast_reaches_users(client, admin, user):
    h = admin["headers"]
    r = client.post("/api/v1/admin/broadcasts", json={"title": "Scheduled maintenance", "message": "Sunday 02:00", "audience": "users", "severity": "warning"}, headers=h)
    assert r.status_code == 201 and r.json()["recipient_count"] >= 1
    n = client.get("/api/v1/notifications?q=Scheduled", headers=user["headers"]).json()
    assert n["meta"]["total"] >= 1
    assert client.get("/api/v1/notifications/broadcasts", headers=user["headers"]).json()


def test_error_envelope_never_leaks_internals(client, admin):
    r = client.get("/api/v1/admin/users/999999", headers=admin["headers"])
    assert r.status_code == 404
    body = r.json()
    assert set(body) == {"error"} and {"code", "message", "request_id"} <= set(body["error"])
    assert "sqlalchemy" not in r.text.lower() and "traceback" not in r.text.lower()
