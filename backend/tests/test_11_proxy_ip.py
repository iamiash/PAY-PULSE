from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.core.middleware import client_ip


def _request(peer: str, *, x_forwarded_for: str | None = None, x_real_ip: str | None = None):
    headers = {}
    if x_forwarded_for is not None:
        headers["x-forwarded-for"] = x_forwarded_for
    if x_real_ip is not None:
        headers["x-real-ip"] = x_real_ip
    return SimpleNamespace(headers=headers, client=SimpleNamespace(host=peer))


def test_forwarded_ip_is_ignored_for_untrusted_peer(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_CIDRS", "10.0.0.0/8")
    request = _request("198.51.100.20", x_forwarded_for="203.0.113.9")

    assert client_ip(request) == "198.51.100.20"


def test_forwarded_chain_skips_trusted_proxy_hops(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_CIDRS", "10.0.0.0/8")
    request = _request("10.0.0.3", x_forwarded_for="198.51.100.7, 10.0.0.2")

    assert client_ip(request) == "198.51.100.7"


def test_invalid_forwarded_ip_falls_back_to_peer(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_CIDRS", "10.0.0.0/8")
    request = _request("10.0.0.3", x_forwarded_for="not-an-ip")

    assert client_ip(request) == "10.0.0.3"


def test_invalid_trusted_proxy_network_is_rejected():
    with pytest.raises(ValidationError, match="TRUSTED_PROXY_CIDRS"):
        Settings(_env_file=None, ENVIRONMENT="test", TRUSTED_PROXY_CIDRS="not-a-network")


def test_x_real_ip_is_used_only_from_a_trusted_peer(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_CIDRS", "10.0.0.0/8")
    trusted_request = _request("10.0.0.3", x_real_ip="203.0.113.10")
    untrusted_request = _request("198.51.100.20", x_real_ip="203.0.113.10")

    assert client_ip(trusted_request) == "203.0.113.10"
    assert client_ip(untrusted_request) == "198.51.100.20"
