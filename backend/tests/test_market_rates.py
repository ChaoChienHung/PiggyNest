"""Daily web rates: refresh rules, fallbacks, and manual overrides."""
from datetime import timedelta
from decimal import Decimal

import httpx
import pytest

from app.core.config import settings
from app.domain import market_rates
from app.domain.fx import rates_to_ntd
from app.models.market_rate import MarketRate
from app.models.user import User

URL = "/api/v1/auth/me/rates"


class Provider:
    """Stands in for the web provider and counts the requests."""

    def __init__(self):
        self.calls = 0
        self.fail = False
        self.sgd = 0.04
        self.body = None

    def get(self, url, params, timeout):
        self.calls += 1
        if self.fail:
            raise httpx.ConnectError("offline")
        body = self.body if self.body is not None else [
            {"date": "2026-12-22", "base": "TWD", "quote": "SGD", "rate": self.sgd},
            {"date": "2026-12-22", "base": "TWD", "quote": "VND", "rate": 788.8},
            {"date": "2026-12-22", "base": "TWD", "quote": "TWD", "rate": 1},
            {"date": "2026-12-22", "base": "TWD", "quote": "USDC", "rate": 0.03},
            {"date": "2026-12-22", "base": "TWD", "quote": "BAD", "rate": 0},
        ]
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))


@pytest.fixture
def provider(monkeypatch):
    fake = Provider()
    monkeypatch.setattr(settings, "MARKET_RATES_ENABLED", True)
    monkeypatch.setattr(market_rates, "_last_failure", None)
    monkeypatch.setattr(market_rates.httpx, "get", fake.get)
    return fake


def login(client, name):
    client.post("/api/v1/auth/register", json={
        "username": name, "email": f"{name}@example.com", "password": "password"})
    token = client.post("/api/v1/auth/login", data={
        "username": f"{name}@example.com", "password": "password"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def rates(client, headers):
    response = client.get(URL, headers=headers)
    assert response.status_code == 200, response.text
    return {rate["currency"]: rate for rate in response.json()}


def test_web_rate_replaces_the_default_and_is_fetched_once_a_day(client, provider, monkeypatch):
    headers = login(client, "web_a")
    first = rates(client, headers)
    assert set(first) == {"SGD", "VND"}
    assert first["SGD"]["rate_to_ntd"] == 25
    assert first["SGD"]["source"] == "web"
    assert first["SGD"]["updated_at"].startswith("2026-12-22")
    assert first["VND"]["rate_to_ntd"] == pytest.approx(0.00126775)
    rates(client, headers)
    assert provider.calls == 1

    provider.sgd = 0.05
    tomorrow = market_rates._now() + timedelta(days=1)
    monkeypatch.setattr(market_rates, "_now", lambda: tomorrow)
    assert rates(client, headers)["SGD"]["rate_to_ntd"] == 20
    assert provider.calls == 2


def test_manual_rate_wins_per_user_until_switched_back(client, db, provider):
    mine, other = login(client, "web_b"), login(client, "web_c")
    rates(client, mine)
    saved = client.put(f"{URL}/SGD", headers=mine, json={"rate_to_ntd": 24}).json()
    assert (saved["rate_to_ntd"], saved["source"], saved["web_rate_to_ntd"]) == (24, "manual", 25)
    assert rates(client, mine)["SGD"]["source"] == "manual"
    assert rates(client, other)["SGD"]["source"] == "web"
    user = db.query(User).filter(User.username == "web_b").one()
    assert rates_to_ntd(db, user.id)["SGD"] == Decimal(24)

    back = client.delete(f"{URL}/SGD", headers=mine)
    assert back.status_code == 200
    assert (back.json()["rate_to_ntd"], back.json()["source"]) == (25, "web")
    assert rates_to_ntd(db, user.id)["SGD"] == Decimal(25)


def test_provider_failure_keeps_saved_rates_and_waits_before_retrying(client, provider, monkeypatch):
    headers = login(client, "web_d")
    provider.fail = True
    fallback = rates(client, headers)
    assert (fallback["SGD"]["rate_to_ntd"], fallback["SGD"]["source"]) == (24, "default")
    assert client.delete(f"{URL}/SGD", headers=headers).status_code == 409
    rates(client, headers)
    assert provider.calls == 1

    provider.fail = False
    later = market_rates._now() + timedelta(minutes=11)
    monkeypatch.setattr(market_rates, "_now", lambda: later)
    assert rates(client, headers)["SGD"]["source"] == "web"

    provider.fail = True
    next_day = later + timedelta(days=1)
    monkeypatch.setattr(market_rates, "_now", lambda: next_day)
    kept = rates(client, headers)["SGD"]
    assert (kept["rate_to_ntd"], kept["source"]) == (25, "web")
    assert kept["updated_at"].startswith("2026-12-22")


@pytest.mark.parametrize("body", [[], {"message": "not found"}, [{"quote": "SGD"}], [None]])
def test_unusable_response_is_ignored(client, db, provider, body):
    provider.body = body
    assert rates(client, login(client, "web_e"))["SGD"]["source"] == "default"
    assert db.query(MarketRate).count() == 0
