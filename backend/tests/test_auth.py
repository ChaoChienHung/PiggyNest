import re
from pathlib import Path


def test_register_user(client):
    response = client.post(
        "/api/v1/auth/register",
        json={"username": "testuser", "email": "test@example.com", "password": "securepassword"}
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["email"] == "test@example.com"
    assert "id" in data

    # Test duplicate registration
    response_dup = client.post(
        "/api/v1/auth/register",
        json={"username": "testuser", "email": "test@example.com", "password": "securepassword"}
    )
    assert response_dup.status_code == 400

def test_login_user(client):
    # First register
    client.post(
        "/api/v1/auth/register",
        json={"username": "loginuser", "email": "login@example.com", "password": "mypassword"}
    )
    
    # Then login
    response = client.post(
        "/api/v1/auth/login",
        data={"username": "login@example.com", "password": "mypassword"}
    )
    assert response.status_code == 200
    data = response.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"

def test_test_token(client):
    # Register and login
    client.post(
        "/api/v1/auth/register",
        json={"username": "tokenuser", "email": "token@example.com", "password": "mypassword"}
    )
    login_response = client.post(
        "/api/v1/auth/login",
        data={"username": "token@example.com", "password": "mypassword"}
    )
    token = login_response.json()["access_token"]
    
    headers = {"Authorization": f"Bearer {token}"}
    response = client.post("/api/v1/auth/test-token", headers=headers)
    assert response.status_code == 200
    assert response.json()["email"] == "token@example.com"


def test_algorithm_name_is_not_a_valid_signing_key(client):
    from datetime import datetime, timedelta
    from jose import jwt

    user = client.post("/api/v1/auth/register", json={
        "username": "forgery_user", "email": "forgery@example.com", "password": "password",
    }).json()
    forged = jwt.encode({
        "sub": str(user["id"]), "exp": datetime.utcnow() + timedelta(minutes=5),
    }, "HS256", algorithm="HS256")
    response = client.post("/api/v1/auth/test-token", headers={"Authorization": f"Bearer {forged}"})
    assert response.status_code == 401


def test_transactions_per_page_setting_is_per_user(client):
    def login(name):
        client.post("/api/v1/auth/register", json={
            "username": name, "email": f"{name}@example.com", "password": "password"})
        token = client.post("/api/v1/auth/login", data={
            "username": f"{name}@example.com", "password": "password"}).json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    first, second = login("page_size_a"), login("page_size_b")
    assert client.post("/api/v1/auth/test-token", headers=first).json()["transactions_per_page"] == 20
    for value in (10, 50, 0):
        updated = client.put("/api/v1/auth/me", headers=first, json={"transactions_per_page": value})
        assert updated.status_code == 200 and updated.json()["transactions_per_page"] == value
    assert client.put("/api/v1/auth/me", headers=first, json={"transactions_per_page": 7}).status_code == 422
    assert client.post("/api/v1/auth/test-token", headers=first).json()["transactions_per_page"] == 0
    assert client.post("/api/v1/auth/test-token", headers=second).json()["transactions_per_page"] == 20


def test_date_format_setting_is_per_user_and_keeps_stored_dates(client):
    def login(name):
        client.post("/api/v1/auth/register", json={
            "username": name, "email": f"{name}@example.com", "password": "password"})
        token = client.post("/api/v1/auth/login", data={
            "username": f"{name}@example.com", "password": "password"}).json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    first, second = login("date_format_a"), login("date_format_b")
    assert client.post("/api/v1/auth/test-token", headers=first).json()["date_format"] == "YYYY-MM-DD"
    bank = client.post("/api/v1/piggy-banks", headers=first, json={"name": "Dates"}).json()["id"]
    tx = client.post(f"/api/v1/piggy-banks/{bank}/transactions", headers=first, json={
        "amount": -5, "type": "expense", "date": "2026-03-04T00:00:00"}).json()

    for value in ("DD/MM/YYYY", "MM/DD/YYYY"):
        updated = client.put("/api/v1/auth/me", headers=first, json={"date_format": value})
        assert updated.status_code == 200 and updated.json()["date_format"] == value
    assert client.put("/api/v1/auth/me", headers=first, json={"date_format": "YY.MM.DD"}).status_code == 422
    assert client.post("/api/v1/auth/test-token", headers=second).json()["date_format"] == "YYYY-MM-DD"
    # The setting only changes how clients present dates; stored values stay ISO.
    stored = client.get(f"/api/v1/transactions/{tx['id']}", headers=first).json()
    assert stored["date"].startswith("2026-03-04")


def test_existing_test_domain_account_can_load_profile(client, db):
    from app.core.security import get_password_hash
    from app.models.user import User

    db.add(User(username="local_bob", email="local_bob@piggynest.test",
                hashed_password=get_password_hash("password")))
    db.commit()
    login = client.post("/api/v1/auth/login", data={
        "username": "local_bob@piggynest.test", "password": "password",
    })
    assert login.status_code == 200
    profile = client.post("/api/v1/auth/test-token", headers={
        "Authorization": f"Bearer {login.json()['access_token']}"
    })
    assert profile.status_code == 200, profile.text
    assert profile.json()["email"] == "local_bob@piggynest.test"


def test_currency_rates_and_display_currency_are_per_user(client):
    def login(name):
        client.post("/api/v1/auth/register", json={
            "username": name, "email": f"{name}@example.com", "password": "password"})
        token = client.post("/api/v1/auth/login", data={
            "username": f"{name}@example.com", "password": "password"}).json()["access_token"]
        return {"Authorization": f"Bearer {token}"}

    first, second = login("rate_a"), login("rate_b")
    assert client.get("/api/v1/auth/me/rates", headers=first).json()[0]["rate_to_ntd"] == 24
    assert client.get("/api/v1/auth/me/rates", headers=second).json()[0]["rate_to_ntd"] == 24
    profile = client.post("/api/v1/auth/test-token", headers=first).json()
    assert profile["display_currency"] == "NTD"
    assert client.put("/api/v1/auth/me", headers=first, json={"display_currency": "SGD"}).json()["display_currency"] == "SGD"
    assert client.put("/api/v1/auth/me", headers=first, json={"display_currency": "Abc"}).status_code == 422
    assert client.post("/api/v1/auth/test-token", headers=second).json()["display_currency"] == "NTD"
    assert profile["net_worth_hidden"] is False
    assert client.put("/api/v1/auth/me", headers=first, json={"net_worth_hidden": True}).json()["net_worth_hidden"] is True
    assert client.post("/api/v1/auth/test-token", headers=second).json()["net_worth_hidden"] is False

    url = "/api/v1/auth/me/rates/SGD"
    response = client.put(url, headers=first, json={"rate_to_ntd": "23.5012"})
    assert response.status_code == 200, response.text
    assert response.json()["rate_to_ntd"] == 23.5012
    assert response.json()["updated_at"]
    assert client.get("/api/v1/auth/me/rates", headers=first).json()[0]["currency"] == "SGD"
    assert client.get("/api/v1/auth/me/rates", headers=second).json()[0]["rate_to_ntd"] == 24
    for bad in (0, -1, "23.12345", "NaN", "Infinity"):
        assert client.put(url, headers=first, json={"rate_to_ntd": bad}).status_code == 422
    assert client.put("/api/v1/auth/me/rates/NTD", headers=first, json={"rate_to_ntd": 1}).status_code == 422
    assert client.put(url, headers=second, json={"rate_to_ntd": 24}).status_code == 200
    assert client.get("/api/v1/auth/me/rates", headers=first).json()[0]["rate_to_ntd"] == 23.5012
    assert client.put("/api/v1/auth/me/rates/AUD", headers=first, json={"rate_to_ntd": 21}).status_code == 200


def test_default_rate_backfill_only_adds_missing_rows(client, db):
    from app.domain.default_rates import add_missing_default_rates
    from app.models.currency_rate import CurrencyRate
    from app.models.user import User

    for name in ("legacy_rate_a", "legacy_rate_b"):
        assert client.post("/api/v1/auth/register", json={
            "username": name, "email": f"{name}@example.com", "password": "password",
        }).status_code == 200
    first = db.query(User).filter(User.username == "legacy_rate_a").one()
    second = db.query(User).filter(User.username == "legacy_rate_b").one()
    db.query(CurrencyRate).filter(CurrencyRate.user_id == first.id).delete()
    db.query(CurrencyRate).filter(CurrencyRate.user_id == second.id).one().rate_to_ntd = 25
    db.commit()

    assert add_missing_default_rates(db) == 1
    assert db.query(CurrencyRate).filter(CurrencyRate.user_id == first.id).one().rate_to_ntd == 24
    assert db.query(CurrencyRate).filter(CurrencyRate.user_id == second.id).one().rate_to_ntd == 25
    assert add_missing_default_rates(db) == 0


def test_documented_development_account_can_register(client):
    readme = (Path(__file__).resolve().parents[2] / "README.md").read_text(encoding="utf-8")
    section = readme.split("## Development test account", 1)[1].split("\n## ", 1)[0]
    username, email, password = (
        re.search(rf"- {field}: `([^`]+)`", section).group(1) for field in ("Username", "Email", "Password")
    )
    response = client.post(
        "/api/v1/auth/register", json={"username": username, "email": email, "password": password}
    )
    assert response.status_code == 200, response.text


def register(client, name, password="securepassword"):
    assert client.post("/api/v1/auth/register", json={
        "username": name, "email": f"{name}@example.com", "password": password}).status_code == 200


def unlocked_as(client, password):
    response = client.post("/api/v1/auth/unlock", json={"password": password})
    if response.status_code != 200:
        return response.status_code
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    return client.post("/api/v1/auth/test-token", headers=headers).json()["username"]


def test_only_account_unlocks_with_its_password(client, monkeypatch):
    from app.api.v1 import auth

    monkeypatch.setattr(auth, "_unlock_attempts", [])
    monkeypatch.setattr(auth.settings, "UNLOCK_EMAIL", "")
    assert client.get("/api/v1/auth/setup").json() == {"needs_setup": True, "can_unlock": False}
    assert unlocked_as(client, "securepassword") == 409
    register(client, "first")
    assert client.get("/api/v1/auth/setup").json() == {"needs_setup": False, "can_unlock": True}
    assert unlocked_as(client, "wrong") == 400
    assert unlocked_as(client, "securepassword") == "first"


def test_several_accounts_unlock_only_the_configured_one(client, monkeypatch):
    from app.api.v1 import auth

    monkeypatch.setattr(auth, "_unlock_attempts", [])
    monkeypatch.setattr(auth.settings, "UNLOCK_EMAIL", "")
    register(client, "first", "first-password")
    register(client, "second", "second-password")
    assert client.get("/api/v1/auth/setup").json() == {"needs_setup": False, "can_unlock": False}
    assert unlocked_as(client, "first-password") == 409

    monkeypatch.setattr(auth.settings, "UNLOCK_EMAIL", "second@example.com")
    assert client.get("/api/v1/auth/setup").json()["can_unlock"] is True
    assert unlocked_as(client, "first-password") == 400
    assert unlocked_as(client, "second-password") == "second"

    monkeypatch.setattr(auth.settings, "UNLOCK_EMAIL", "nobody@example.com")
    assert client.get("/api/v1/auth/setup").json()["can_unlock"] is False


def test_guessing_the_unlock_password_is_slowed_down(client, monkeypatch):
    from app.api.v1 import auth

    monkeypatch.setattr(auth, "_unlock_attempts", [])
    monkeypatch.setattr(auth.settings, "UNLOCK_EMAIL", "")
    register(client, "first")
    assert [unlocked_as(client, "wrong") for _ in range(auth.MAX_UNLOCK_ATTEMPTS)] == [400] * auth.MAX_UNLOCK_ATTEMPTS
    assert unlocked_as(client, "securepassword") == 429
    # The owner is not locked out: signing in by email still works, and the wait ends by itself.
    assert client.post("/api/v1/auth/login", data={
        "username": "first@example.com", "password": "securepassword"}).status_code == 200
    monkeypatch.setattr(auth, "UNLOCK_WINDOW_SECONDS", 0)
    assert unlocked_as(client, "securepassword") == "first"
