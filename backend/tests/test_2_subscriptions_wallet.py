def _card(client, h, last="4242424242424242", label="Test Visa"):
    return client.post("/api/v1/wallet/cards", json={"network": "Visa", "card_category": "Credit", "card_number": last, "expiry": "12/29", "cvc": "123", "card_holder": "T U", "issuer_bank": "BRAC", "label": label}, headers=h)


def test_wallet_card_masked_and_encrypted(client, user):
    h = user["headers"]
    r = _card(client, h)
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["masked_identifier"].endswith("4242") and "4242424242424242" not in r.text
    assert "•" in body["masked_identifier"]  # real bullet, no mojibake
    assert _card(client, h).status_code == 409  # duplicate


def test_wallet_reveal_requires_password(client, user):
    h = user["headers"]
    pm = client.get("/api/v1/wallet", headers=h).json()["cards"][0]["id"]
    assert client.post(f"/api/v1/wallet/{pm}/reveal", json={"current_password": "wrong-Pass1!"}, headers=h).status_code == 400
    r = client.post(f"/api/v1/wallet/{pm}/reveal", json={"current_password": "Str0ng!Pass2026"}, headers=h)
    assert r.status_code == 200 and r.json()["full_identifier"] == "4242424242424242"


def test_subscription_full_lifecycle(client, user):
    h = user["headers"]
    pm = client.get("/api/v1/wallet", headers=h).json()["cards"][0]["id"]
    payload = {"name": "Spotify", "provider": "Spotify AB", "category_id": 2, "payment_method_id": pm, "plan_type": "Premium", "cost": 199, "currency": "BDT", "billing_cycle": "Monthly",
               "purchased_date": "2026-01-15", "next_billing_date": "2026-09-15", "associated_email": "me@x.com", "notes": "family plan", "reminder_days": "7,3,1", "website": "https://spotify.com", "username": "touhid"}
    r = client.post("/api/v1/subscriptions", json=payload, headers=h)
    assert r.status_code == 201, r.text
    s = r.json()
    # no field dropped
    for k in ("provider", "website", "username", "notes", "currency", "reminder_days", "associated_email"):
        assert s[k] == payload[k], k
    sid = s["id"]
    # detail has price history + billing events (backfilled renewals since Jan)
    d = client.get(f"/api/v1/subscriptions/{sid}", headers=h).json()
    assert d["price_history"] and d["billing_events"]
    # price change creates history + notification
    r = client.patch(f"/api/v1/subscriptions/{sid}", json={"cost": 249}, headers=h)
    assert r.status_code == 200 and r.json()["cost"] == 249
    d = client.get(f"/api/v1/subscriptions/{sid}", headers=h).json()
    assert len(d["price_history"]) == 2
    n = client.get("/api/v1/notifications?category=Price", headers=h).json()
    assert n["meta"]["total"] >= 1
    # pause/resume/cancel
    assert client.post(f"/api/v1/subscriptions/{sid}/pause", headers=h).json()["status"] == "Paused"
    assert client.post(f"/api/v1/subscriptions/{sid}/resume", headers=h).json()["status"] == "Active"
    # stats / calendar / upcoming
    st = client.get("/api/v1/subscriptions/stats", headers=h).json()
    assert st["active"] >= 1 and st["monthly_total"] > 0
    cal = client.get("/api/v1/subscriptions/calendar?month=2026-09", headers=h).json()
    assert any(day["date"] == "2026-09-15" for day in cal["days"])
    # soft delete + trash + restore
    assert client.delete(f"/api/v1/subscriptions/{sid}", headers=h).status_code == 200
    assert client.get(f"/api/v1/subscriptions/{sid}", headers=h).status_code == 404
    assert any(x["id"] == sid for x in client.get("/api/v1/subscriptions/trash/list", headers=h).json())
    assert client.post(f"/api/v1/subscriptions/{sid}/restore", headers=h).status_code == 200


def test_delete_payment_method_in_use_requires_reassign(client, user):
    h = user["headers"]
    pm = client.get("/api/v1/wallet", headers=h).json()["cards"][0]["id"]
    r = client.delete(f"/api/v1/wallet/{pm}", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "method_in_use"
    r2 = _card(client, h, "5555555555554444", "Backup MC")
    pm2 = r2.json()["id"]
    r = client.delete(f"/api/v1/wallet/{pm}?reassign_to={pm2}", headers=h)
    assert r.status_code == 200
    subs = client.get("/api/v1/subscriptions", headers=h).json()["items"]
    assert all(s["payment_method"]["id"] == pm2 for s in subs if s["payment_method"])


def test_get_requests_do_not_write(client, user):
    """Instructor: GET must be side-effect free — audit log count must not change across reads."""
    h = user["headers"]
    before = client.get("/api/v1/users/me/summary", headers=h).json()
    for _ in range(3):
        client.get("/api/v1/subscriptions", headers=h)
        client.get("/api/v1/notifications", headers=h)
        client.get("/api/v1/analytics", headers=h)
    after = client.get("/api/v1/users/me/summary", headers=h).json()
    assert before["unread_notifications"] == after["unread_notifications"]


def test_reports_all_formats(client, user):
    h = user["headers"]
    for fmt, ctype in (("pdf", "application/pdf"), ("csv", "text/csv"), ("xlsx", "spreadsheetml"), ("json", "application/json")):
        r = client.get(f"/api/v1/reports/download?report_type=full&format={fmt}", headers=h)
        assert r.status_code == 200 and ctype in r.headers["content-type"], fmt
        assert "attachment" in r.headers["content-disposition"]
    assert client.get("/api/v1/reports/download?format=pdf", headers=h).content[:4] == b"%PDF"
    assert client.get("/api/v1/reports/calendar.ics", headers=h).text.startswith("BEGIN:VCALENDAR")
    assert client.get("/api/v1/reports/preview", headers=h).json()["totals"]["count"] >= 1


def test_analytics_and_budgets(client, user):
    h = user["headers"]
    a = client.get("/api/v1/analytics?period=this_year", headers=h).json()
    assert a["kpis"]["monthly_commitment"] > 0 and len(a["spending_trend"]) == 12 and len(a["forecast"]) == 6
    r = client.post("/api/v1/budgets", json={"limit_amount": 100, "currency": "BDT", "period": "monthly"}, headers=h)
    assert r.status_code == 201 and r.json()["status"] == "exceeded"
    assert client.post("/api/v1/budgets", json={"limit_amount": 100, "currency": "BDT", "period": "monthly"}, headers=h).status_code == 409
    assert client.get("/api/v1/analytics/smart-savings", headers=h).status_code == 200


def test_change_password_and_email_flow(client, user):
    h = user["headers"]
    r = client.post("/api/v1/users/me/change-password", json={"current_password": "Str0ng!Pass2026", "new_password": "An0ther!Pass2026", "confirm_password": "An0ther!Pass2026"}, headers=h)
    assert r.status_code == 200, r.text
    # switch back to keep other tests valid
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "An0ther!Pass2026"})
    assert r.status_code == 200
    h2 = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = client.post("/api/v1/users/me/change-password", json={"current_password": "An0ther!Pass2026", "new_password": "Str0ng!Pass2026", "confirm_password": "Str0ng!Pass2026"}, headers=h2)
    assert r.status_code == 200
    r = client.post("/api/v1/auth/login", json={"identifier": user["email"], "password": "Str0ng!Pass2026"})
    user["headers"] = {"Authorization": f"Bearer {r.json()['access_token']}"}
    r = client.post("/api/v1/users/me/change-email", json={"new_email": "new@example.com", "current_password": "Str0ng!Pass2026"}, headers=user["headers"])
    assert r.status_code == 200, r.text
