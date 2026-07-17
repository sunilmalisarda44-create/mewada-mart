"""
Mewada Mart — backend regression suite for the new features + hooks.
Covers:
- Auth (register, login, lockout, /me)
- Email verification (resend + verify)
- Forgot / reset password
- Addresses CRUD + is_default flip
- Notifications (order placed, shipped, delivered, returns, refund)
- Products / search
- Cart, Coins, Wishlist
- Admin dashboard
- Legacy OTP mock login

Target: http://localhost:8001 (internal) as instructed by main agent.
"""
import os
import re
import uuid
import time
import pytest
import requests

BASE_URL = os.environ.get("MEWADA_BACKEND_URL", "http://localhost:8001").rstrip("/")
API = f"{BASE_URL}/api"

ADMIN = {"email": "admin@mewadamart.com", "password": "Admin@123"}
SELLER = {"email": "seller@mewadamart.com", "password": "Seller@123"}
CUSTOMER = {"email": "customer@mewadamart.com", "password": "Customer@123"}


# --------------- helpers ---------------
def H(tok):
    return {"Authorization": f"Bearer {tok}", "Content-Type": "application/json"}


def _login(session, creds):
    r = session.post(f"{API}/auth/login", json=creds, timeout=30)
    assert r.status_code == 200, f"login failed {creds['email']}: {r.status_code} {r.text}"
    j = r.json()
    return j["access_token"], j["user"]


def _register_customer(session, email=None, password="Pass@123"):
    email = email or f"TEST_c_{uuid.uuid4().hex[:10]}@ex.com"
    r = session.post(f"{API}/auth/register", json={
        "email": email, "password": password, "name": "TestCust", "role": "customer"
    })
    assert r.status_code == 200, r.text
    j = r.json()
    return email, password, j["access_token"], j["user"]


def _extract_token_from_link(link: str) -> str:
    m = re.search(r"token=([^&]+)", link or "")
    assert m, f"no token in link: {link}"
    return m.group(1)


# --------------- fixtures ---------------
@pytest.fixture(scope="session")
def s():
    ses = requests.Session()
    ses.headers.update({"Content-Type": "application/json"})
    return ses


@pytest.fixture(scope="session")
def admin_token(s):
    tok, _ = _login(s, ADMIN)
    return tok


@pytest.fixture(scope="session")
def seller_token(s):
    tok, u = _login(s, SELLER)
    return tok, u


@pytest.fixture(scope="session")
def customer_creds(s):
    tok, u = _login(s, CUSTOMER)
    return tok, u


# --------------- Auth base ---------------
class TestAuthBase:
    def test_root_ok(self, s):
        r = s.get(f"{API}/", timeout=10)
        assert r.status_code == 200
        assert r.json().get("app") == "Mewada Mart"

    def test_register_new_customer_grants_100_coins(self, s):
        email, pw, tok, user = _register_customer(s)
        assert user["role"] == "customer"
        assert user["email_verified"] is False
        assert isinstance(tok, str) and len(tok) > 10

        # /me confirms unverified
        r = s.get(f"{API}/auth/me", headers=H(tok))
        assert r.status_code == 200
        me = r.json()
        assert me["email"] == email.lower()  # backend normalises to lowercase
        assert me["email_verified"] is False
        assert "phone" in me  # nullable

        # coins balance = 100
        cb = s.get(f"{API}/coins/balance", headers=H(tok))
        assert cb.status_code == 200
        cbj = cb.json()
        assert cbj.get("balance") == 100, cbj

    def test_login_seeded_customer_email_verified(self, s):
        r = s.post(f"{API}/auth/login", json=CUSTOMER)
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["user"]["email_verified"] is True
        assert j["user"]["role"] == "customer"
        assert "access_token" in j

    def test_me_includes_phone_and_verified_flag(self, s, customer_creds):
        tok, _ = customer_creds
        r = s.get(f"{API}/auth/me", headers=H(tok))
        assert r.status_code == 200
        me = r.json()
        assert "email_verified" in me and isinstance(me["email_verified"], bool)
        assert "phone" in me  # can be None but must be present in schema


# --------------- Login lockout (uses a fresh account so we don't lock the seeded one) ---------------
class TestLockout:
    def test_five_failed_logins_lock_account(self, s):
        # Fresh account so we don't pollute seeded customer state
        email, pw, _, _ = _register_customer(s)
        # 5 failed attempts
        codes = []
        for _ in range(5):
            r = s.post(f"{API}/auth/login", json={"email": email, "password": "wrong-pass"})
            codes.append(r.status_code)
        # First 4 should be 401, 5th should be 423 (locked)
        assert codes[:4] == [401, 401, 401, 401], codes
        assert codes[4] == 423, codes

        # Now correct password should still be rejected with 423
        r = s.post(f"{API}/auth/login", json={"email": email, "password": pw})
        assert r.status_code == 423, r.text
        assert "lock" in r.text.lower()


# --------------- Email verification ---------------
class TestEmailVerification:
    def test_resend_for_verified_returns_ok_no_link(self, s):
        r = s.post(f"{API}/auth/verify-email/resend", json={"email": CUSTOMER["email"]})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("ok") is True
        # Must not leak a mock_link for already-verified users
        assert "mock_link" not in j

    def test_resend_for_unverified_returns_mock_link_and_verifies(self, s):
        email, pw, tok, user = _register_customer(s)
        assert user["email_verified"] is False

        r = s.post(f"{API}/auth/verify-email/resend", json={"email": email})
        assert r.status_code == 200, r.text
        j = r.json()
        assert "mock_link" in j, j
        token = _extract_token_from_link(j["mock_link"])
        assert token

        # verify the token
        rv = s.post(f"{API}/auth/verify-email", json={"token": token})
        assert rv.status_code == 200, rv.text
        assert rv.json().get("ok") is True

        # /me now shows verified
        me = s.get(f"{API}/auth/me", headers=H(tok)).json()
        assert me["email_verified"] is True


# --------------- Forgot / reset ---------------
class TestForgotReset:
    def test_forgot_and_reset_password_flow(self, s):
        email, old_pw, tok, _ = _register_customer(s)

        # request reset
        r = s.post(f"{API}/auth/forgot-password", json={"email": email})
        assert r.status_code == 200, r.text
        j = r.json()
        assert "mock_link" in j, j
        token = _extract_token_from_link(j["mock_link"])

        # reset with new password
        new_pw = "NewPass@456"
        rr = s.post(f"{API}/auth/reset-password", json={"token": token, "new_password": new_pw})
        assert rr.status_code == 200, rr.text
        assert rr.json().get("ok") is True

        # new password works
        r2 = s.post(f"{API}/auth/login", json={"email": email, "password": new_pw})
        assert r2.status_code == 200, r2.text

        # old password fails (401 or 423 if lockout is triggered — task says either is acceptable)
        r3 = s.post(f"{API}/auth/login", json={"email": email, "password": old_pw})
        assert r3.status_code in (401, 423), r3.status_code

    def test_forgot_for_unknown_email_still_200_no_leak(self, s):
        r = s.post(f"{API}/auth/forgot-password", json={
            "email": f"nobody_{uuid.uuid4().hex[:6]}@nowhere.com"
        })
        assert r.status_code == 200
        j = r.json()
        # no mock_link should be returned since user doesn't exist
        assert "mock_link" not in j


# --------------- Addresses ---------------
class TestAddresses:
    def _addr(self, is_default=False, label="Home"):
        return {
            "label": label,
            "name": "Priya Sharma",
            "phone": "9999999999",
            "line1": "Flat 12, Green Society",
            "line2": "Near park",
            "city": "Mumbai",
            "state": "MH",
            "pincode": "400001",
            "is_default": is_default,
        }

    def test_addresses_crud_and_default_flip(self, s, customer_creds):
        tok, _ = customer_creds

        # cleanup pre-existing default via listing
        # Create first (default=true)
        r = s.post(f"{API}/addresses", headers=H(tok), json=self._addr(is_default=True, label="Home"))
        assert r.status_code == 200, r.text
        a1 = r.json()
        assert a1["is_default"] is True
        aid1 = a1["id"]

        # Create second (default=true) — first should flip to False
        r = s.post(f"{API}/addresses", headers=H(tok), json=self._addr(is_default=True, label="Office"))
        assert r.status_code == 200, r.text
        a2 = r.json()
        assert a2["is_default"] is True
        aid2 = a2["id"]

        # list — a1 should now be is_default=False, a2 True
        rl = s.get(f"{API}/addresses", headers=H(tok))
        assert rl.status_code == 200
        by_id = {a["id"]: a for a in rl.json()}
        assert by_id[aid1]["is_default"] is False, by_id[aid1]
        assert by_id[aid2]["is_default"] is True, by_id[aid2]

        # PUT — edit label
        upd = self._addr(is_default=False, label="Home2")
        ru = s.put(f"{API}/addresses/{aid1}", headers=H(tok), json=upd)
        assert ru.status_code == 200, ru.text
        assert ru.json()["label"] == "Home2"

        # DELETE both
        d1 = s.delete(f"{API}/addresses/{aid1}", headers=H(tok))
        assert d1.status_code == 200
        d2 = s.delete(f"{API}/addresses/{aid2}", headers=H(tok))
        assert d2.status_code == 200

        # DELETE non-existent -> 404
        d3 = s.delete(f"{API}/addresses/does-not-exist", headers=H(tok))
        assert d3.status_code == 404


# --------------- Notifications + order hooks ---------------
class TestNotificationsAndOrderHooks:
    @pytest.fixture(scope="class")
    def full_order_flow(self, s):
        """Register a fresh customer, add product to cart, checkout via razorpay,
        return {tok, customer_id, order_id, product_id}"""
        email, pw, tok, user = _register_customer(s)
        # Pick a product
        prods = s.get(f"{API}/products").json()
        assert prods, "no products seeded"
        prod = prods[0]
        # Add to cart
        r = s.post(f"{API}/cart/add", headers=H(tok),
                   json={"product_id": prod["id"], "qty": 1})
        assert r.status_code == 200, r.text

        # Create razorpay order
        r = s.post(f"{API}/payments/razorpay/order", headers=H(tok),
                   json={"address": "TEST addr, MH 400001", "phone": "9999999999"})
        assert r.status_code == 200, r.text
        rpo = r.json()
        assert rpo["mock_mode"] is True

        # Verify
        r = s.post(f"{API}/payments/razorpay/verify", headers=H(tok), json={
            "order_id": "ignored",
            "razorpay_order_id": rpo["razorpay_order_id"],
            "razorpay_payment_id": f"pay_MOCK{uuid.uuid4().hex[:10]}",
            "razorpay_signature": f"mock_sig_{uuid.uuid4().hex[:10]}",
            "coins_used": 0,
        })
        assert r.status_code == 200, r.text
        order = r.json()
        assert order["payment_status"] == "paid"
        return {
            "tok": tok,
            "user_id": user["id"],
            "order_id": order["id"],
            "product_id": prod["id"],
            "email": email,
        }

    def test_order_placed_notification_created(self, s, full_order_flow):
        tok = full_order_flow["tok"]
        # Wait briefly to let insert flush
        time.sleep(0.4)
        r = s.get(f"{API}/notifications", headers=H(tok))
        assert r.status_code == 200, r.text
        j = r.json()
        assert "items" in j and "unread" in j
        titles = [i["title"] for i in j["items"]]
        assert "Order placed" in titles, titles
        assert j["unread"] >= 1

    def test_mark_as_read_reduces_unread(self, s, full_order_flow):
        tok = full_order_flow["tok"]
        r = s.get(f"{API}/notifications", headers=H(tok)).json()
        before = r["unread"]
        assert before >= 1
        target = next(i for i in r["items"] if not i["read"])
        rm = s.post(f"{API}/notifications/{target['id']}/read", headers=H(tok))
        assert rm.status_code == 200
        after = s.get(f"{API}/notifications", headers=H(tok)).json()["unread"]
        assert after == before - 1, (before, after)

    def test_mark_all_read_clears_unread(self, s, full_order_flow):
        tok = full_order_flow["tok"]
        rm = s.post(f"{API}/notifications/read-all", headers=H(tok))
        assert rm.status_code == 200
        after = s.get(f"{API}/notifications", headers=H(tok)).json()["unread"]
        assert after == 0

    def test_shipped_notification_includes_tracking(self, s, full_order_flow, seller_token):
        """Seller ships the order → customer receives notification with tracking MEW*"""
        stok, _ = seller_token
        oid = full_order_flow["order_id"]
        r = s.post(f"{API}/orders/{oid}/status", headers=H(stok), json={"status": "shipped"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j.get("tracking_number", "").startswith("MEW"), j

        time.sleep(0.4)
        cust_tok = full_order_flow["tok"]
        notes = s.get(f"{API}/notifications", headers=H(cust_tok)).json()["items"]
        # Find recent shipped notif
        shipped = [n for n in notes if n["title"] == "Order shipped"]
        assert shipped, notes
        assert "MEW" in shipped[0]["body"], shipped[0]

    def test_delivered_creates_notification(self, s, full_order_flow, seller_token):
        stok, _ = seller_token
        oid = full_order_flow["order_id"]
        r = s.post(f"{API}/orders/{oid}/status", headers=H(stok), json={"status": "delivered"})
        assert r.status_code == 200, r.text

        time.sleep(0.4)
        cust_tok = full_order_flow["tok"]
        notes = s.get(f"{API}/notifications", headers=H(cust_tok)).json()["items"]
        assert any(n["title"] == "Order delivered" for n in notes), notes

    def test_return_flow_notifications(self, s, full_order_flow, admin_token):
        """Customer creates return → admin approves → pickup → refund. Customer gets 3 notifications."""
        cust_tok = full_order_flow["tok"]
        oid = full_order_flow["order_id"]

        # Customer creates return
        r = s.post(f"{API}/returns", headers=H(cust_tok), json={
            "order_id": oid, "reason": "damaged"
        })
        assert r.status_code == 200, r.text
        rid = r.json()["id"]

        # Admin approves
        r = s.post(f"{API}/returns/{rid}/decision", headers=H(admin_token),
                   json={"approve": True, "note": "approved by test"})
        assert r.status_code == 200, r.text
        # Admin marks pickup
        r = s.post(f"{API}/returns/{rid}/pickup", headers=H(admin_token), json={})
        assert r.status_code == 200, r.text
        # Admin refunds
        r = s.post(f"{API}/returns/{rid}/refund", headers=H(admin_token), json={"note": "auto refund"})
        assert r.status_code == 200, r.text
        rj = r.json()
        assert rj["status"] == "refunded"
        assert rj["refund_txn"].startswith("REFUND-MOCK-"), rj

        time.sleep(0.5)
        notes = s.get(f"{API}/notifications", headers=H(cust_tok)).json()["items"]
        titles = [n["title"] for n in notes]
        assert "Return approved" in titles, titles
        assert "Pickup complete" in titles, titles
        assert "Refund issued" in titles, titles
        # Refund body should contain the txn id starting with REFUND-MOCK-
        refund_note = [n for n in notes if n["title"] == "Refund issued"][0]
        assert "REFUND-MOCK-" in refund_note["body"], refund_note


# --------------- Products browsing ---------------
class TestBrowsing:
    def test_categories_at_least_5(self, s):
        r = s.get(f"{API}/categories")
        assert r.status_code == 200
        cats = r.json()
        assert len(cats) >= 5, cats

    def test_products_at_least_6(self, s):
        r = s.get(f"{API}/products")
        assert r.status_code == 200
        prods = r.json()
        assert len(prods) >= 6, len(prods)

    def test_search_advanced_filters(self, s):
        r = s.get(f"{API}/products/search/advanced",
                  params={"q": "dress", "min_price": 1000, "max_price": 3000, "sort_by": "price_asc"})
        assert r.status_code == 200
        items = r.json()
        # ascending
        prices = [it["price"] for it in items]
        assert prices == sorted(prices), prices
        for it in items:
            assert 1000 <= it["price"] <= 3000, it["price"]
        # at least one result matches "dress"
        assert any(re.search(r"dress", (it.get("title", "") + it.get("description", "")), re.I) for it in items), items


# --------------- Cart & Coins ---------------
class TestCartCoins:
    def test_cart_enrichment_and_line_total(self, s):
        email, pw, tok, user = _register_customer(s)
        prods = s.get(f"{API}/products").json()
        prod = prods[0]
        s.post(f"{API}/cart/add", headers=H(tok), json={"product_id": prod["id"], "qty": 2})
        r = s.get(f"{API}/cart", headers=H(tok))
        assert r.status_code == 200
        c = r.json()
        assert c["total"] > 0
        line = c["items"][0]
        assert line["product_id"] == prod["id"]
        assert "product" in line
        assert line["line_total"] == prod["price"] * 2

    def test_coins_use_reduces_balance(self, s):
        email, pw, tok, user = _register_customer(s)
        # welcome 100 coins
        bal_before = s.get(f"{API}/coins/balance", headers=H(tok)).json()["balance"]
        assert bal_before == 100

        r = s.post(f"{API}/coins/use", headers=H(tok), json={"amount": 10, "reason": "discount"})
        assert r.status_code == 200, r.text
        assert r.json()["new_balance"] == 90

        bal_after = s.get(f"{API}/coins/balance", headers=H(tok)).json()["balance"]
        assert bal_after == 90


# --------------- Wishlist ---------------
class TestWishlist:
    def test_add_list_remove(self, s):
        email, pw, tok, user = _register_customer(s)
        prods = s.get(f"{API}/products").json()
        prod = prods[0]
        r = s.post(f"{API}/wishlist/add", headers=H(tok), json={"product_id": prod["id"]})
        assert r.status_code == 200

        r = s.get(f"{API}/wishlist", headers=H(tok))
        assert r.status_code == 200
        items = r.json()["items"]
        assert any(it["product_id"] == prod["id"] for it in items)

        r = s.post(f"{API}/wishlist/remove", headers=H(tok), json={"product_id": prod["id"]})
        assert r.status_code == 200

        r = s.get(f"{API}/wishlist", headers=H(tok))
        assert r.status_code == 200
        assert r.json()["items"] == []


# --------------- Admin dashboard ---------------
class TestAdmin:
    def test_admin_dashboard_returns_numerics(self, s, admin_token):
        r = s.get(f"{API}/admin/dashboard", headers=H(admin_token))
        assert r.status_code == 200
        d = r.json()
        for k in ("users_count", "sellers_count", "pending_kyc", "orders_count", "products_count", "revenue"):
            assert k in d, k
            assert isinstance(d[k], (int, float)), (k, d[k])


# --------------- Legacy OTP regression ---------------
class TestOTPMock:
    def test_send_and_verify(self, s):
        phone = f"9{uuid.uuid4().int % 1_000_000_000:09d}"  # 10 digits
        r = s.post(f"{API}/auth/otp/send", json={"phone": phone})
        assert r.status_code == 200, r.text
        assert r.json().get("ok") is True

        r = s.post(f"{API}/auth/otp/verify", json={"phone": phone, "code": "123456", "name": "OTP User"})
        assert r.status_code == 200, r.text
        j = r.json()
        assert j["user"]["role"] == "customer"
        assert isinstance(j["access_token"], str) and j["access_token"]
