from fastapi import FastAPI, APIRouter, Depends, HTTPException, status, Query
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import re
import io
import logging
import secrets
import uuid
import bcrypt
import jwt as pyjwt
from pathlib import Path
from pydantic import BaseModel, EmailStr, Field
from typing import List, Optional
from datetime import datetime, timedelta, timezone
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

MONGO_URL = os.environ['MONGO_URL']
DB_NAME = os.environ['DB_NAME']
JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALGORITHM = os.environ.get('JWT_ALGORITHM', 'HS256')
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.environ.get('ACCESS_TOKEN_EXPIRE_MINUTES', 1440))

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title="Mewada Mart API")
api = APIRouter(prefix="/api")
bearer = HTTPBearer(auto_error=False)

# ---------- Utils ----------
def now_iso():
    return datetime.now(timezone.utc).isoformat()

def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode('utf-8'), bcrypt.gensalt(rounds=12)).decode('utf-8')

def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode('utf-8'), hashed.encode('utf-8'))
    except Exception:
        return False

def create_token(user_id: str, role: str) -> str:
    payload = {
        "user_id": user_id,
        "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES),
        "iat": datetime.now(timezone.utc),
    }
    return pyjwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def decode_token(token: str) -> Optional[dict]:
    try:
        return pyjwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except Exception:
        return None

AADHAAR_RE = re.compile(r'^\d{12}$')
PAN_RE = re.compile(r'^[A-Z]{5}[0-9]{4}[A-Z]$')

# ---------- Auth lockout & email tokens ----------
MAX_LOGIN_ATTEMPTS = 5
LOCK_MINUTES = 15
EMAIL_TOKEN_TTL_HOURS = 24
RESET_TOKEN_TTL_HOURS = 1
FRONTEND_URL = os.environ.get('FRONTEND_URL', '')  # optional; used only for building mock links

def gen_url_token() -> str:
    return secrets.token_urlsafe(32)

def iso_after(hours: int = 0, minutes: int = 0) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours, minutes=minutes)).isoformat()

def is_iso_expired(iso_ts: Optional[str]) -> bool:
    if not iso_ts:
        return True
    try:
        return datetime.now(timezone.utc) > datetime.fromisoformat(iso_ts)
    except Exception:
        return True

async def get_commission_rate() -> float:
    rec = await db.settings.find_one({"key": "commission_rate"})
    if rec and isinstance(rec.get("value"), (int, float)):
        return float(rec["value"])
    return 10.0

async def set_commission_rate(rate: float):
    await db.settings.update_one(
        {"key": "commission_rate"},
        {"$set": {"value": round(rate, 2), "updated_at": now_iso()}},
        upsert=True,
    )

async def mock_send_email(to: str, subject: str, body: str, link: Optional[str] = None):
    """Mock email sender — logs to stdout so devs can grab the link.
    Swap this for Resend/SendGrid later without touching call sites."""
    logging.getLogger(__name__).info(f"[MOCK EMAIL] to={to} | subject={subject}")
    if link:
        logging.getLogger(__name__).info(f"[MOCK EMAIL] link={link}")
    logging.getLogger(__name__).info(f"[MOCK EMAIL] body={body}")

async def push_notification(user_id: str, title: str, body: str, ntype: str = "system", ref_id: Optional[str] = None):
    """Insert a notification row for the user. Silent-safe on any error."""
    try:
        await db.notifications.insert_one({
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "title": title,
            "body": body,
            "type": ntype,
            "ref_id": ref_id,
            "read": False,
            "created_at": now_iso(),
        })
    except Exception as e:
        logging.getLogger(__name__).warning(f"push_notification failed: {e}")

# ---------- Models ----------
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str
    role: str = Field(pattern="^(customer|seller)$")
    # seller-only
    store_name: Optional[str] = None
    aadhaar: Optional[str] = None
    pan: Optional[str] = None

class LoginIn(BaseModel):
    email: EmailStr
    password: str

class OTPSendIn(BaseModel):
    phone: str = Field(min_length=10, max_length=15)

class OTPVerifyIn(BaseModel):
    phone: str
    code: str
    name: Optional[str] = None  # required if new user

class RazorpayCreateIn(BaseModel):
    address: str
    phone: str

class RazorpayVerifyIn(BaseModel):
    order_id: str  # our order id
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    coins_used: int = 0  # coins applied for discount

class UserOut(BaseModel):
    id: str
    email: EmailStr
    name: str
    role: str
    kyc_status: Optional[str] = None
    store_name: Optional[str] = None
    email_verified: bool = False
    phone: Optional[str] = None

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

class CategoryIn(BaseModel):
    name: str
    icon: Optional[str] = "grid"

class ProductIn(BaseModel):
    title: str
    description: str
    price: float
    category_id: str
    image_url: str
    stock: int = 10

class CartItemIn(BaseModel):
    product_id: str
    qty: int = 1

class CheckoutIn(BaseModel):
    address: str
    phone: str
    payment_method: str = "mock_card"

class OrderStatusIn(BaseModel):
    status: str  # placed, shipped, delivered

class ReturnIn(BaseModel):
    order_id: str
    reason: str
    item_product_ids: Optional[List[str]] = None  # if omitted, entire order

class WishlistItemIn(BaseModel):
    product_id: str

class ReviewIn(BaseModel):
    product_id: str
    rating: int = Field(ge=1, le=5)
    comment: str = Field(max_length=500)

class CoinsTransactionIn(BaseModel):
    amount: int
    reason: str  # "order", "review", "referral", "admin"

class RefundIn(BaseModel):
    note: Optional[str] = None

class KYCDecisionIn(BaseModel):
    approve: bool
    note: Optional[str] = None

# ---------- Auth dependencies ----------
async def get_current_user(cred: HTTPAuthorizationCredentials = Depends(bearer)):
    if not cred:
        raise HTTPException(status_code=401, detail="Missing token")
    payload = decode_token(cred.credentials)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = await db.users.find_one({"id": payload.get("user_id")}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user

def require_roles(*roles):
    async def checker(user=Depends(get_current_user)):
        # Direct role match (customer/seller/admin)
        if user.get("role") in roles:
            return user

        # Backwards-compatible: allow "admin" requirement to accept any admin user
        if "admin" in roles and user.get("role") == "admin":
            return user

        # Support admin sub-roles (e.g. finance_admin, support_admin)
        # If a required role looks like an admin subrole and the user is an admin with that subrole, allow.
        for r in roles:
            if user.get("role") == "admin" and user.get("admin_role") == r:
                return user

        raise HTTPException(status_code=403, detail="Insufficient privileges")
    return checker

def user_to_out(u: dict) -> UserOut:
    return UserOut(
        id=u["id"], email=u["email"], name=u["name"], role=u["role"],
        kyc_status=u.get("kyc_status"), store_name=u.get("store_name"),
        email_verified=bool(u.get("email_verified", False)),
        phone=u.get("phone"),
    )

# ---------- Auth routes ----------
@api.post("/auth/register", response_model=TokenOut)
async def register(body: RegisterIn):
    if await db.users.find_one({"email": body.email.lower()}):
        raise HTTPException(status_code=400, detail="Email already registered")

    kyc_status = None
    if body.role == "seller":
        if not body.store_name or not body.aadhaar or not body.pan:
            raise HTTPException(status_code=400, detail="Seller requires store_name, aadhaar, pan")
        if not AADHAAR_RE.match(body.aadhaar):
            raise HTTPException(status_code=400, detail="Invalid Aadhaar (12 digits)")
        if not PAN_RE.match(body.pan.upper()):
            raise HTTPException(status_code=400, detail="Invalid PAN format (e.g., ABCDE1234F)")
        kyc_status = "pending"

    uid = str(uuid.uuid4())
    verify_token = gen_url_token()
    doc = {
        "id": uid,
        "email": body.email.lower(),
        "password_hash": hash_password(body.password),
        "name": body.name,
        "role": body.role,
        "created_at": now_iso(),
        "is_active": True,
        "email_verified": False,
        "email_verify_token": verify_token,
        "email_verify_expires": iso_after(hours=EMAIL_TOKEN_TTL_HOURS),
        "failed_login_attempts": 0,
        "locked_until": None,
    }
    if body.role == "seller":
        doc.update({
            "store_name": body.store_name,
            "aadhaar": body.aadhaar,
            "pan": body.pan.upper(),
            "kyc_status": kyc_status,
        })
    await db.users.insert_one(doc)
    # Welcome coins for new customers (matches seeded users)
    if body.role == "customer":
        await db.coins.insert_one({
            "user_id": uid,
            "balance": 100,
            "transactions": [{
                "id": str(uuid.uuid4()),
                "amount": 100,
                "reason": "welcome_bonus",
                "created_at": now_iso(),
            }],
        })
    verify_link = f"{FRONTEND_URL}/verify-email?token={verify_token}" if FRONTEND_URL else f"/verify-email?token={verify_token}"
    await mock_send_email(
        to=body.email,
        subject="Verify your Mewada Mart email",
        body=f"Hi {body.name}, please verify your email to unlock all features.",
        link=verify_link,
    )
    await push_notification(uid, "Welcome to Mewada Mart", "Verify your email to unlock all features.", "system")
    token = create_token(uid, body.role)
    user_public = {k: v for k, v in doc.items() if k != "password_hash"}
    return TokenOut(access_token=token, user=user_to_out(user_public))

@api.post("/auth/login", response_model=TokenOut)
async def login(body: LoginIn):
    email = body.email.lower()
    user = await db.users.find_one({"email": email})
    # Uniform 401 for missing user to avoid enumeration
    if not user:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    # Lockout check
    if user.get("locked_until") and not is_iso_expired(user.get("locked_until")):
        raise HTTPException(status_code=423, detail=f"Account locked. Try again after {LOCK_MINUTES} minutes.")
    if not verify_password(body.password, user["password_hash"]):
        attempts = int(user.get("failed_login_attempts", 0)) + 1
        upd: dict = {"failed_login_attempts": attempts}
        if attempts >= MAX_LOGIN_ATTEMPTS:
            upd["locked_until"] = iso_after(minutes=LOCK_MINUTES)
            upd["failed_login_attempts"] = 0
        await db.users.update_one({"id": user["id"]}, {"$set": upd})
        if upd.get("locked_until"):
            raise HTTPException(status_code=423, detail=f"Too many failed attempts. Locked for {LOCK_MINUTES} minutes.")
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="Account disabled")
    # success — clear counters
    await db.users.update_one({"id": user["id"]}, {"$set": {"failed_login_attempts": 0, "locked_until": None, "last_login_at": now_iso()}})
    token = create_token(user["id"], user["role"])
    return TokenOut(access_token=token, user=user_to_out(user))

@api.get("/auth/me", response_model=UserOut)
async def me(user=Depends(get_current_user)):
    return user_to_out(user)

# ---------- OTP Login (Mock — always 123456 in this env) ----------
MOCK_OTP = "123456"

@api.post("/auth/otp/send")
async def otp_send(body: OTPSendIn):
    # Store the OTP with expiry for realism (still always 123456 for demo)
    await db.otps.update_one(
        {"phone": body.phone},
        {"$set": {"code": MOCK_OTP, "expires_at": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()}},
        upsert=True,
    )
    logger.info(f"[MOCK OTP] Phone {body.phone} -> code {MOCK_OTP}")
    return {"ok": True, "mock_hint": f"Use code {MOCK_OTP} (mock mode)"}

@api.post("/auth/otp/verify", response_model=TokenOut)
async def otp_verify(body: OTPVerifyIn):
    rec = await db.otps.find_one({"phone": body.phone})
    if not rec or rec.get("code") != body.code:
        raise HTTPException(status_code=401, detail="Invalid or expired OTP")
    # Find or create customer account keyed by phone
    user = await db.users.find_one({"phone": body.phone})
    if not user:
        uid = str(uuid.uuid4())
        user = {
            "id": uid,
            "phone": body.phone,
            "email": f"{body.phone}@phone.mewadamart.in",
            "password_hash": hash_password(str(uuid.uuid4())),
            "name": body.name or f"User {body.phone[-4:]}",
            "role": "customer",
            "created_at": now_iso(),
            "is_active": True,
        }
        await db.users.insert_one(user)
    await db.otps.delete_one({"phone": body.phone})
    token = create_token(user["id"], user["role"])
    return TokenOut(access_token=token, user=user_to_out(user))

# ---------- Categories & Products (public browse) ----------
@api.get("/categories")
async def list_categories():
    cats = await db.categories.find({}, {"_id": 0}).to_list(500)
    return cats

@api.get("/products")
async def list_products(category_id: Optional[str] = None, q: Optional[str] = None, seller_id: Optional[str] = None):
    filt: dict = {"is_active": True, "approval_status": {"$ne": "rejected"}}
    if seller_id:
        # Sellers see all their products (any status). Public listing when no seller_id filters to approved.
        filt["seller_id"] = seller_id
    else:
        filt["approval_status"] = "approved"
    if category_id:
        filt["category_id"] = category_id
    if q:
        filt["title"] = {"$regex": q, "$options": "i"}
    items = await db.products.find(filt, {"_id": 0}).sort("created_at", -1).to_list(200)
    return items

@api.get("/products/{pid}")
async def get_product(pid: str):
    p = await db.products.find_one({"id": pid}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Not found")
    return p

# ---------- Seller product management ----------
@api.post("/seller/products")
async def create_product(body: ProductIn, seller=Depends(require_roles("seller"))):
    if seller.get("kyc_status") != "approved":
        raise HTTPException(status_code=403, detail="KYC not approved")
    pid = str(uuid.uuid4())
    doc = {
        "id": pid,
        "seller_id": seller["id"],
        "seller_name": seller.get("store_name") or seller["name"],
        "title": body.title,
        "description": body.description,
        "price": body.price,
        "category_id": body.category_id,
        "image_url": body.image_url,
        "stock": body.stock,
        "is_active": True,
        "approval_status": "pending",
        "created_at": now_iso(),
    }
    await db.products.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/seller/products/{pid}")
async def update_seller_product(pid: str, body: ProductIn, seller=Depends(require_roles("seller"))):
    existing = await db.products.find_one({"id": pid, "seller_id": seller["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Not found")
    update = {
        "title": body.title,
        "description": body.description,
        "price": body.price,
        "category_id": body.category_id,
        "image_url": body.image_url,
        "stock": body.stock,
        "updated_at": now_iso(),
    }
    # If material fields (title/price/description/image/category) changed and it was already approved, send back to pending.
    material_changed = any(existing.get(k) != update[k] for k in ("title", "description", "price", "category_id", "image_url"))
    if material_changed and existing.get("approval_status") == "approved":
        update["approval_status"] = "pending"
    await db.products.update_one({"id": pid}, {"$set": update})
    doc = await db.products.find_one({"id": pid}, {"_id": 0})
    return doc

class StockPatchIn(BaseModel):
    stock: int = Field(ge=0)

@api.patch("/seller/products/{pid}/stock")
async def patch_seller_stock(pid: str, body: StockPatchIn, seller=Depends(require_roles("seller"))):
    r = await db.products.update_one({"id": pid, "seller_id": seller["id"]}, {"$set": {"stock": body.stock, "updated_at": now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True, "stock": body.stock}

@api.delete("/seller/products/{pid}")
async def delete_product(pid: str, seller=Depends(require_roles("seller"))):
    r = await db.products.delete_one({"id": pid, "seller_id": seller["id"]})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Not found")
    return {"ok": True}

@api.get("/seller/dashboard")
async def seller_dashboard(seller=Depends(require_roles("seller"))):
    orders = await db.orders.find({"seller_ids": seller["id"]}, {"_id": 0}).to_list(500)
    total_sales = 0.0
    total_orders = len(orders)
    for o in orders:
        for it in o.get("items", []):
            if it.get("seller_id") == seller["id"]:
                total_sales += it["price"] * it["qty"]
    products_count = await db.products.count_documents({"seller_id": seller["id"]})
    return {
        "kyc_status": seller.get("kyc_status"),
        "total_sales": round(total_sales, 2),
        "total_orders": total_orders,
        "products_count": products_count,
        "recent_orders": orders[-10:][::-1],
    }

# ---------- Cart ----------
@api.get("/cart")
async def get_cart(user=Depends(require_roles("customer"))):
    cart = await db.carts.find_one({"user_id": user["id"]}, {"_id": 0}) or {"user_id": user["id"], "items": []}
    # enrich
    enriched = []
    total = 0.0
    for it in cart.get("items", []):
        p = await db.products.find_one({"id": it["product_id"]}, {"_id": 0})
        if p:
            line = {**it, "product": p, "line_total": p["price"] * it["qty"]}
            total += line["line_total"]
            enriched.append(line)
    return {"items": enriched, "total": round(total, 2)}

@api.post("/cart/add")
async def add_cart(body: CartItemIn, user=Depends(require_roles("customer"))):
    p = await db.products.find_one({"id": body.product_id})
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart:
        await db.carts.insert_one({"user_id": user["id"], "items": [{"product_id": body.product_id, "qty": body.qty}]})
    else:
        items = cart.get("items", [])
        found = False
        for it in items:
            if it["product_id"] == body.product_id:
                it["qty"] += body.qty
                found = True
        if not found:
            items.append({"product_id": body.product_id, "qty": body.qty})
        await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    return {"ok": True}

@api.post("/cart/remove")
async def remove_cart(body: CartItemIn, user=Depends(require_roles("customer"))):
    cart = await db.carts.find_one({"user_id": user["id"]})
    if cart:
        items = [it for it in cart.get("items", []) if it["product_id"] != body.product_id]
        await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    return {"ok": True}

# ---------- Wishlist ----------
@api.get("/wishlist")
async def get_wishlist(user=Depends(require_roles("customer"))):
    wl = await db.wishlists.find_one({"user_id": user["id"]}, {"_id": 0}) or {"user_id": user["id"], "items": []}
    # Enrich with product data
    enriched = []
    for item in wl.get("items", []):
        p = await db.products.find_one({"id": item["product_id"]}, {"_id": 0})
        if p:
            enriched.append({**item, "product": p})
    return {"items": enriched}

@api.post("/wishlist/add")
async def add_wishlist(body: WishlistItemIn, user=Depends(require_roles("customer"))):
    p = await db.products.find_one({"id": body.product_id})
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    wl = await db.wishlists.find_one({"user_id": user["id"]})
    if not wl:
        await db.wishlists.insert_one({"user_id": user["id"], "items": [{"product_id": body.product_id, "added_at": now_iso()}]})
    else:
        items = wl.get("items", [])
        found = any(it["product_id"] == body.product_id for it in items)
        if not found:
            items.append({"product_id": body.product_id, "added_at": now_iso()})
            await db.wishlists.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    return {"ok": True}

@api.post("/wishlist/remove")
async def remove_wishlist(body: WishlistItemIn, user=Depends(require_roles("customer"))):
    wl = await db.wishlists.find_one({"user_id": user["id"]})
    if wl:
        items = [it for it in wl.get("items", []) if it["product_id"] != body.product_id]
        await db.wishlists.update_one({"user_id": user["id"]}, {"$set": {"items": items}})
    return {"ok": True}

# ---------- Product Reviews ----------
@api.get("/products/{pid}/reviews")
async def get_product_reviews(pid: str):
    reviews = await db.reviews.find({"product_id": pid}, {"_id": 0}).sort("created_at", -1).to_list(100)
    product = await db.products.find_one({"id": pid}, {"_id": 0, "id": 1, "title": 1})
    avg_rating = 0.0
    if reviews:
        avg_rating = round(sum(r.get("rating", 0) for r in reviews) / len(reviews), 1)
    return {"product": product, "reviews": reviews, "avg_rating": avg_rating, "total_reviews": len(reviews)}

@api.post("/products/{pid}/reviews")
async def create_review(pid: str, body: ReviewIn, user=Depends(require_roles("customer"))):
    # Check if user has purchased this product
    order = await db.orders.find_one({
        "user_id": user["id"],
        "items.product_id": pid,
        "status": "delivered"
    })
    if not order:
        raise HTTPException(status_code=400, detail="Can only review purchased products")
    
    # Check if already reviewed
    existing = await db.reviews.find_one({"product_id": pid, "user_id": user["id"]})
    if existing:
        raise HTTPException(status_code=400, detail="You have already reviewed this product")
    
    rid = str(uuid.uuid4())
    doc = {
        "id": rid,
        "product_id": pid,
        "user_id": user["id"],
        "user_name": user["name"],
        "rating": body.rating,
        "comment": body.comment,
        "helpful_count": 0,
        "created_at": now_iso(),
    }
    await db.reviews.insert_one(doc)
    
    # Award coins for review (10 coins)
    await db.coins.update_one(
        {"user_id": user["id"]},
        {"$inc": {"balance": 10}, "$push": {"transactions": {
            "id": str(uuid.uuid4()),
            "amount": 10,
            "reason": "review",
            "created_at": now_iso(),
        }}},
        upsert=True
    )
    
    doc.pop("_id", None)
    return doc

# ---------- Mewada Coins ----------
@api.get("/coins/balance")
async def get_coins_balance(user=Depends(require_roles("customer"))):
    coins = await db.coins.find_one({"user_id": user["id"]}, {"_id": 0}) or {"user_id": user["id"], "balance": 0, "transactions": []}
    return coins

@api.post("/coins/use")
async def use_coins(body: CoinsTransactionIn, user=Depends(require_roles("customer"))):
    coins = await db.coins.find_one({"user_id": user["id"]})
    if not coins or coins.get("balance", 0) < body.amount:
        raise HTTPException(status_code=400, detail="Insufficient coins")
    
    await db.coins.update_one(
        {"user_id": user["id"]},
        {"$inc": {"balance": -body.amount}, "$push": {"transactions": {
            "id": str(uuid.uuid4()),
            "amount": -body.amount,
            "reason": body.reason,
            "created_at": now_iso(),
        }}}
    )
    return {"ok": True, "new_balance": (coins.get("balance", 0) - body.amount)}

# ---------- AI Recommendations ----------
@api.get("/recommendations")
async def get_recommendations(user: Optional[str] = None):
    """Simple recommendation engine based on popular products and categories"""
    if user:
        # Get user's purchase history
        orders = await db.orders.find({"user_id": user}, {"_id": 0, "items": 1}).to_list(10)
        purchased_cats = set()
        for order in orders:
            for item in order.get("items", []):
                p = await db.products.find_one({"id": item.get("product_id")}, {"_id": 0, "category_id": 1})
                if p:
                    purchased_cats.add(p["category_id"])
        
        # Recommend products from same categories
        if purchased_cats:
            recs = await db.products.find(
                {"category_id": {"$in": list(purchased_cats)}, "is_active": True},
                {"_id": 0}
            ).sort("created_at", -1).to_list(10)
            return {"recommendations": recs, "type": "personalized"}
    
    # Fallback: trending/popular products
    prods = await db.products.find({"is_active": True}, {"_id": 0}).sort("created_at", -1).to_list(10)
    return {"recommendations": prods, "type": "trending"}

# ---------- Search with Filters ----------
@api.get("/products/search/advanced")
async def search_advanced(
    q: Optional[str] = None,
    category_id: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    seller_id: Optional[str] = None,
    sort_by: Optional[str] = None,  # "price_asc", "price_desc", "newest", "popular"
):
    filt = {"is_active": True}
    if q:
        filt["$or"] = [
            {"title": {"$regex": q, "$options": "i"}},
            {"description": {"$regex": q, "$options": "i"}},
        ]
    if category_id:
        filt["category_id"] = category_id
    if min_price or max_price:
        price_filt = {}
        if min_price:
            price_filt["$gte"] = min_price
        if max_price:
            price_filt["$lte"] = max_price
        filt["price"] = price_filt
    if seller_id:
        filt["seller_id"] = seller_id
    
    sort_spec = ("created_at", -1)
    if sort_by == "price_asc":
        sort_spec = ("price", 1)
    elif sort_by == "price_desc":
        sort_spec = ("price", -1)
    elif sort_by == "newest":
        sort_spec = ("created_at", -1)
    
    items = await db.products.find(filt, {"_id": 0}).sort(*sort_spec).to_list(200)
    return items


# ---------- Checkout & Orders ----------
def _gen_tracking_number() -> str:
    return f"MEW{uuid.uuid4().hex[:10].upper()}"

@api.post("/payments/razorpay/order")
async def razorpay_create_order(body: RazorpayCreateIn, user=Depends(require_roles("customer"))):
    """Mock Razorpay order creation. In production, calls Razorpay Orders API."""
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart or not cart.get("items"):
        raise HTTPException(status_code=400, detail="Cart is empty")
    total = 0.0
    for it in cart["items"]:
        p = await db.products.find_one({"id": it["product_id"]}, {"_id": 0})
        if p:
            total += p["price"] * it["qty"]
    rzp_order_id = f"order_MOCK{uuid.uuid4().hex[:14]}"
    # Persist a pending intent so verify can match
    await db.payment_intents.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "razorpay_order_id": rzp_order_id,
        "amount": round(total, 2),
        "address": body.address,
        "phone": body.phone,
        "status": "created",
        "created_at": now_iso(),
    })
    return {
        "razorpay_order_id": rzp_order_id,
        "amount": int(total * 100),  # paise
        "currency": "INR",
        "key_id": "rzp_mock_key",
        "mock_mode": True,
    }

@api.post("/payments/razorpay/verify")
async def razorpay_verify(body: RazorpayVerifyIn, user=Depends(require_roles("customer"))):
    """Mock signature verification. In production, verify HMAC of order_id|payment_id with secret."""
    intent = await db.payment_intents.find_one({"razorpay_order_id": body.razorpay_order_id, "user_id": user["id"]})
    if not intent:
        raise HTTPException(status_code=404, detail="Payment intent not found")
    # In real integration: hmac.new(secret, f"{order_id}|{payment_id}".encode(), sha256).hexdigest() == signature
    if not body.razorpay_signature.startswith("mock_sig_"):
        raise HTTPException(status_code=400, detail="Invalid signature")

    # Build order from cart
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart or not cart.get("items"):
        raise HTTPException(status_code=400, detail="Cart is empty")
    items = []; seller_ids = set(); total = 0.0
    for it in cart["items"]:
        p = await db.products.find_one({"id": it["product_id"]}, {"_id": 0})
        if not p: continue
        items.append({"product_id": p["id"], "title": p["title"], "price": p["price"],
                      "qty": it["qty"], "image_url": p.get("image_url"), "seller_id": p["seller_id"]})
        seller_ids.add(p["seller_id"]); total += p["price"] * it["qty"]

    # Apply coin discount
    coin_discount = min(body.coins_used or 0, total)
    final_total = round(total - coin_discount, 2)

    oid = str(uuid.uuid4())
    order = {
        "id": oid, "user_id": user["id"], "user_name": user["name"],
        "items": items, "total": final_total,
        "original_total": total,
        "coins_used": body.coins_used or 0,
        "coin_discount": coin_discount,
        "address": intent["address"], "phone": intent["phone"],
        "payment_method": "razorpay",
        "payment_status": "paid",
        "payment_txn": body.razorpay_payment_id,
        "razorpay_order_id": body.razorpay_order_id,
        "status": "placed",
        "seller_ids": list(seller_ids),
        "timeline": [{"status": "placed", "at": now_iso()}],
        "tracking_number": None,
        "created_at": now_iso(),
    }
    await db.orders.insert_one(order)
    await db.payment_intents.update_one({"razorpay_order_id": body.razorpay_order_id}, {"$set": {"status": "paid", "order_id": oid}})
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": []}})
    await push_notification(user["id"], "Order placed", f"Your order #{oid[:8].upper()} is confirmed. Total ₹{final_total}", "order", oid)
    for sid in seller_ids:
        await push_notification(sid, "New order", f"You have a new order to fulfill (#{oid[:8].upper()})", "order", oid)
    
    # Deduct coins if used
    if body.coins_used and body.coins_used > 0:
        await db.coins.update_one(
            {"user_id": user["id"]},
            {"$inc": {"balance": -body.coins_used}, "$push": {"transactions": {
                "id": str(uuid.uuid4()),
                "amount": -body.coins_used,
                "reason": "discount",
                "created_at": now_iso(),
            }}}
        )
    
    # Award coins for purchase (1 coin per rupee spent after discount)
    coins_earned = int(final_total)
    await db.coins.update_one(
        {"user_id": user["id"]},
        {"$inc": {"balance": coins_earned}, "$push": {"transactions": {
            "id": str(uuid.uuid4()),
            "amount": coins_earned,
            "reason": "order",
            "created_at": now_iso(),
        }}},
        upsert=True
    )
    
    order.pop("_id", None)
    return order

@api.post("/checkout")
async def checkout(body: CheckoutIn, user=Depends(require_roles("customer"))):
    cart = await db.carts.find_one({"user_id": user["id"]})
    if not cart or not cart.get("items"):
        raise HTTPException(status_code=400, detail="Cart is empty")
    items = []
    seller_ids = set()
    total = 0.0
    for it in cart["items"]:
        p = await db.products.find_one({"id": it["product_id"]}, {"_id": 0})
        if not p:
            continue
        line = {
            "product_id": p["id"],
            "title": p["title"],
            "price": p["price"],
            "qty": it["qty"],
            "image_url": p.get("image_url"),
            "seller_id": p["seller_id"],
        }
        seller_ids.add(p["seller_id"])
        total += p["price"] * it["qty"]
        items.append(line)

    oid = str(uuid.uuid4())
    order = {
        "id": oid,
        "user_id": user["id"],
        "user_name": user["name"],
        "items": items,
        "total": round(total, 2),
        "address": body.address,
        "phone": body.phone,
        "payment_method": body.payment_method,
        "payment_status": "paid",  # mock
        "payment_txn": f"MOCK-{uuid.uuid4().hex[:10].upper()}",
        "status": "placed",
        "seller_ids": list(seller_ids),
        "timeline": [{"status": "placed", "at": now_iso()}],
        "created_at": now_iso(),
    }
    await db.orders.insert_one(order)
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": []}})
    await push_notification(user["id"], "Order placed", f"Your order #{oid[:8].upper()} is confirmed. Total ₹{round(total, 2)}", "order", oid)
    for sid in seller_ids:
        await push_notification(sid, "New order", f"You have a new order to fulfill (#{oid[:8].upper()})", "order", oid)
    
    # Award coins for purchase (1 coin per rupee)
    coins_earned = int(total)
    await db.coins.update_one(
        {"user_id": user["id"]},
        {"$inc": {"balance": coins_earned}, "$push": {"transactions": {
            "id": str(uuid.uuid4()),
            "amount": coins_earned,
            "reason": "order",
            "created_at": now_iso(),
        }}},
        upsert=True
    )
    
    order.pop("_id", None)
    return order

@api.get("/orders")
async def my_orders(user=Depends(get_current_user)):
    filt = {}
    if user["role"] == "customer":
        filt["user_id"] = user["id"]
    elif user["role"] == "seller":
        filt["seller_ids"] = user["id"]
    orders = await db.orders.find(filt, {"_id": 0}).sort("created_at", -1).to_list(500)
    return orders

@api.get("/orders/{oid}")
async def get_order(oid: str, user=Depends(get_current_user)):
    o = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not o:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] == "customer" and o["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "seller" and user["id"] not in o.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Forbidden")
    return o

@api.post("/orders/{oid}/status")
async def update_order_status(oid: str, body: OrderStatusIn, user=Depends(require_roles("seller", "admin"))):
    if body.status not in ("placed", "shipped", "delivered", "cancelled"):
        raise HTTPException(status_code=400, detail="Invalid status")
    o = await db.orders.find_one({"id": oid})
    if not o:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] == "seller" and user["id"] not in o.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Forbidden")
    tl = o.get("timeline", [])
    tl.append({"status": body.status, "at": now_iso()})
    update: dict = {"status": body.status, "timeline": tl}
    if body.status == "shipped" and not o.get("tracking_number"):
        update["tracking_number"] = _gen_tracking_number()

    if body.status == "delivered":
        commission_rate = await get_commission_rate()
        update["commission_rate"] = commission_rate
        seller_line_totals: dict = {}
        for it in o.get("items", []):
            sid = it.get("seller_id")
            seller_line_totals[sid] = seller_line_totals.get(sid, 0.0) + float(it.get("price", 0)) * int(it.get("qty", 0))
        for seller_id, seller_amount in seller_line_totals.items():
            existing_payout = await db.payouts.find_one({"order_id": oid, "seller_id": seller_id})
            if existing_payout:
                continue
            payout_amount = round(seller_amount * (1.0 - commission_rate / 100.0), 2)
            commission_amount = round(seller_amount * (commission_rate / 100.0), 2)
            await db.payouts.insert_one({
                "id": str(uuid.uuid4()),
                "order_id": oid,
                "seller_id": seller_id,
                "seller_name": next((it.get("seller_name") for it in o.get("items", []) if it.get("seller_id") == seller_id), "Seller"),
                "amount": payout_amount,
                "commission_amount": commission_amount,
                "commission_rate": commission_rate,
                "status": "pending",
                "created_at": now_iso(),
                "delivered_at": now_iso(),
            })

    await db.orders.update_one({"id": oid}, {"$set": update})
    status_msg = {
        "placed": "Order confirmed",
        "shipped": "Order shipped",
        "delivered": "Order delivered",
        "cancelled": "Order cancelled",
    }.get(body.status, "Order updated")
    trk = update.get("tracking_number", o.get("tracking_number"))
    body_msg = f"#{oid[:8].upper()} — {body.status.title()}"
    if body.status == "shipped" and trk:
        body_msg += f" • Tracking: {trk}"
    await push_notification(o["user_id"], status_msg, body_msg, "order", oid)
    return {"ok": True, "status": body.status, "tracking_number": update.get("tracking_number", o.get("tracking_number"))}

# ---------- Returns & Refunds ----------
RETURN_WINDOW_DAYS = 7

async def _calc_refund_amount(order: dict, item_ids: Optional[List[str]]) -> float:
    if not item_ids:
        return float(order.get("total", 0))
    total = 0.0
    for it in order.get("items", []):
        if it["product_id"] in item_ids:
            total += float(it["price"]) * int(it["qty"])
    return round(total, 2)

@api.post("/returns")
async def create_return(body: ReturnIn, user=Depends(require_roles("customer"))):
    o = await db.orders.find_one({"id": body.order_id})
    if not o or o["user_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Order not found")
    if o.get("status") != "delivered":
        raise HTTPException(status_code=400, detail="Only delivered orders can be returned")
    # Prevent duplicate open return per order
    existing = await db.returns.find_one({"order_id": body.order_id, "status": {"$in": ["requested", "approved", "picked_up"]}})
    if existing:
        raise HTTPException(status_code=400, detail="A return is already in progress for this order")
    # Return window check (based on last delivered timestamp)
    delivered_at = None
    for t in o.get("timeline", []):
        if t.get("status") == "delivered":
            delivered_at = t.get("at")
    if delivered_at:
        try:
            dt = datetime.fromisoformat(delivered_at)
            if datetime.now(timezone.utc) - dt > timedelta(days=RETURN_WINDOW_DAYS):
                raise HTTPException(status_code=400, detail=f"Return window of {RETURN_WINDOW_DAYS} days has passed")
        except ValueError:
            pass
    # Validate items belong to order
    order_pids = {it["product_id"] for it in o.get("items", [])}
    item_ids = body.item_product_ids or list(order_pids)
    invalid = [p for p in item_ids if p not in order_pids]
    if invalid:
        raise HTTPException(status_code=400, detail="Some items do not belong to this order")

    refund_amount = await _calc_refund_amount(o, item_ids)
    rid = str(uuid.uuid4())
    doc = {
        "id": rid,
        "order_id": body.order_id,
        "user_id": user["id"],
        "user_name": user["name"],
        "reason": body.reason,
        "item_product_ids": item_ids,
        "refund_amount": refund_amount,
        "refund_status": "pending",
        "refund_txn": None,
        "status": "requested",
        "timeline": [{"status": "requested", "at": now_iso()}],
        "created_at": now_iso(),
    }
    await db.returns.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.get("/returns")
async def list_returns(status_filter: Optional[str] = Query(None), user=Depends(get_current_user)):
    filt: dict = {}
    if status_filter:
        filt["status"] = status_filter
    if user["role"] == "admin":
        pass
    else:
        filt["user_id"] = user["id"]
    rs = await db.returns.find(filt, {"_id": 0}).sort("created_at", -1).to_list(500)
    return rs

@api.get("/returns/{rid}")
async def get_return(rid: str, user=Depends(get_current_user)):
    r = await db.returns.find_one({"id": rid}, {"_id": 0})
    if not r:
        raise HTTPException(status_code=404, detail="Not found")
    if user["role"] != "admin" and r["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    # Enrich with order snapshot
    o = await db.orders.find_one({"id": r["order_id"]}, {"_id": 0})
    r["order"] = o
    return r

@api.post("/returns/{rid}/decision")
async def decide_return(rid: str, body: KYCDecisionIn, _=Depends(require_roles("admin"))):
    r = await db.returns.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Not found")
    if r.get("status") != "requested":
        raise HTTPException(status_code=400, detail=f"Cannot decide a return in status '{r.get('status')}'")
    new_status = "approved" if body.approve else "rejected"
    tl = r.get("timeline", [])
    tl.append({"status": new_status, "at": now_iso(), "note": body.note})
    update = {"status": new_status, "note": body.note, "timeline": tl}
    if not body.approve:
        update["refund_status"] = "not_applicable"
    await db.returns.update_one({"id": rid}, {"$set": update})
    await push_notification(
        r["user_id"],
        "Return approved" if body.approve else "Return rejected",
        (body.note or ("Your return request has been approved." if body.approve else "Your return request has been rejected.")),
        "return", rid,
    )
    return {"ok": True, "status": new_status}

@api.post("/returns/{rid}/pickup")
async def mark_pickup(rid: str, _=Depends(require_roles("admin"))):
    r = await db.returns.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Not found")
    if r.get("status") != "approved":
        raise HTTPException(status_code=400, detail="Return must be approved before pickup")
    tl = r.get("timeline", [])
    tl.append({"status": "picked_up", "at": now_iso()})
    await db.returns.update_one({"id": rid}, {"$set": {"status": "picked_up", "timeline": tl}})
    await push_notification(r["user_id"], "Pickup complete", f"We picked up your return #{rid[:8].upper()}. Refund is on the way.", "return", rid)
    return {"ok": True, "status": "picked_up"}

@api.post("/returns/{rid}/refund")
async def issue_refund(rid: str, body: RefundIn, _=Depends(require_roles("admin"))):
    r = await db.returns.find_one({"id": rid})
    if not r:
        raise HTTPException(status_code=404, detail="Not found")
    if r.get("status") not in ("approved", "picked_up"):
        raise HTTPException(status_code=400, detail="Return must be approved or picked up before refund")
    if r.get("refund_status") == "refunded":
        raise HTTPException(status_code=400, detail="Refund already issued")
    refund_txn = f"REFUND-MOCK-{uuid.uuid4().hex[:10].upper()}"
    tl = r.get("timeline", [])
    tl.append({"status": "refunded", "at": now_iso(), "note": body.note, "refund_txn": refund_txn})
    await db.returns.update_one({"id": rid}, {"$set": {
        "status": "refunded",
        "refund_status": "refunded",
        "refund_txn": refund_txn,
        "refunded_at": now_iso(),
        "timeline": tl,
    }})
    await push_notification(
        r["user_id"], "Refund issued",
        f"₹{r.get('refund_amount', 0)} has been refunded • Txn {refund_txn}",
        "refund", rid,
    )
    return {"ok": True, "status": "refunded", "refund_txn": refund_txn, "refund_amount": r.get("refund_amount")}

# ---------- Invoice (PDF) ----------
def _build_invoice_pdf(order: dict, seller_map: dict) -> bytes:
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18*mm, rightMargin=18*mm, topMargin=18*mm, bottomMargin=18*mm)
    styles = getSampleStyleSheet()
    h1 = ParagraphStyle('h1', parent=styles['Heading1'], fontSize=22, textColor=colors.HexColor('#E65100'))
    small = ParagraphStyle('small', parent=styles['Normal'], fontSize=9, textColor=colors.HexColor('#666666'))
    label = ParagraphStyle('label', parent=styles['Normal'], fontSize=9, textColor=colors.HexColor('#71717A'))
    val = ParagraphStyle('val', parent=styles['Normal'], fontSize=11)
    story = []

    story.append(Paragraph("Mewada Mart", h1))
    story.append(Paragraph("Tax Invoice / Bill of Supply", small))
    story.append(Spacer(1, 8))

    meta = [
        [Paragraph("Invoice #", label), Paragraph(order["id"][:8].upper(), val),
         Paragraph("Order Date", label), Paragraph(order.get("created_at", "")[:19].replace("T", " "), val)],
        [Paragraph("Payment", label), Paragraph(f"{order.get('payment_method', 'razorpay').upper()} • {order.get('payment_status', 'paid').upper()}", val),
         Paragraph("Txn ID", label), Paragraph(str(order.get("payment_txn", "-")), val)],
    ]
    t = Table(meta, colWidths=[70, 180, 70, 180])
    t.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
    story.append(t)
    story.append(Spacer(1, 12))

    story.append(Paragraph("<b>Ship To</b>", val))
    story.append(Paragraph(order.get("user_name", ""), val))
    story.append(Paragraph(order.get("address", ""), small))
    story.append(Paragraph(f"Phone: {order.get('phone', '')}", small))
    if order.get("tracking_number"):
        story.append(Paragraph(f"Tracking: {order['tracking_number']}", small))
    story.append(Spacer(1, 14))

    header = ['#', 'Item', 'Sold by', 'Qty', 'Price', 'Total']
    rows = [header]
    subtotal = 0.0
    for i, it in enumerate(order.get("items", []), start=1):
        line = float(it["price"]) * int(it["qty"])
        subtotal += line
        rows.append([
            str(i),
            Paragraph(str(it.get("title", "")), val),
            Paragraph(seller_map.get(it.get("seller_id"), "-"), small),
            str(it["qty"]),
            f"₹{it['price']}",
            f"₹{round(line, 2)}",
        ])
    tbl = Table(rows, colWidths=[18, 210, 110, 30, 60, 60])
    tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#F4F4F5')),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.HexColor('#18181B')),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#FAFAFA')]),
        ('GRID', (0, 0), (-1, -1), 0.25, colors.HexColor('#E4E4E7')),
        ('ALIGN', (3, 1), (5, -1), 'RIGHT'),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 12))

    summary = [
        ['Subtotal', f"₹{round(subtotal, 2)}"],
        ['Shipping', 'Free'],
        ['Grand Total', f"₹{order.get('total', round(subtotal, 2))}"],
    ]
    st = Table(summary, colWidths=[380, 100])
    st.setStyle(TableStyle([
        ('ALIGN', (1, 0), (1, -1), 'RIGHT'),
        ('FONTNAME', (0, -1), (-1, -1), 'Helvetica-Bold'),
        ('TEXTCOLOR', (0, -1), (-1, -1), colors.HexColor('#E65100')),
        ('FONTSIZE', (0, -1), (-1, -1), 12),
        ('LINEABOVE', (0, -1), (-1, -1), 0.5, colors.HexColor('#E4E4E7')),
        ('TOPPADDING', (0, -1), (-1, -1), 6),
    ]))
    story.append(st)

    story.append(Spacer(1, 24))
    story.append(Paragraph("Thank you for shopping with Mewada Mart!", small))
    story.append(Paragraph("This is a system-generated invoice and does not require a signature.", small))

    doc.build(story)
    return buf.getvalue()

@api.get("/orders/{oid}/invoice")
async def download_invoice(oid: str, user=Depends(get_current_user)):
    o = await db.orders.find_one({"id": oid}, {"_id": 0})
    if not o:
        raise HTTPException(status_code=404, detail="Order not found")
    if user["role"] == "customer" and o["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Forbidden")
    if user["role"] == "seller" and user["id"] not in o.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Forbidden")
    seller_ids = list({it.get("seller_id") for it in o.get("items", []) if it.get("seller_id")})
    seller_docs = await db.users.find({"id": {"$in": seller_ids}}, {"_id": 0, "id": 1, "store_name": 1, "name": 1}).to_list(100)
    seller_map = {s["id"]: (s.get("store_name") or s.get("name") or "-") for s in seller_docs}
    pdf_bytes = _build_invoice_pdf(o, seller_map)
    filename = f"mewada-invoice-{o['id'][:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'},
    )

# ---------- Admin ----------
@api.get("/admin/dashboard")
async def admin_dashboard(_=Depends(require_roles("admin"))):
    users_count = await db.users.count_documents({})
    sellers_count = await db.users.count_documents({"role": "seller"})
    pending_kyc = await db.users.count_documents({"role": "seller", "kyc_status": "pending"})
    orders_count = await db.orders.count_documents({})
    products_count = await db.products.count_documents({})
    orders = await db.orders.find({}, {"_id": 0, "total": 1}).to_list(10000)
    revenue = round(sum(o.get("total", 0) for o in orders), 2)
    return {
        "users_count": users_count,
        "sellers_count": sellers_count,
        "pending_kyc": pending_kyc,
        "orders_count": orders_count,
        "products_count": products_count,
        "revenue": revenue,
    }

@api.get("/admin/sellers")
async def list_sellers(status_filter: Optional[str] = None, _=Depends(require_roles("admin"))):
    filt = {"role": "seller"}
    if status_filter:
        filt["kyc_status"] = status_filter
    sellers = await db.users.find(filt, {"_id": 0, "password_hash": 0}).to_list(500)
    return sellers

@api.post("/admin/sellers/{sid}/kyc")
async def decide_kyc(sid: str, body: KYCDecisionIn, _=Depends(require_roles("admin"))):
    new_status = "approved" if body.approve else "rejected"
    r = await db.users.update_one(
        {"id": sid, "role": "seller"},
        {"$set": {"kyc_status": new_status, "kyc_note": body.note}}
    )
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Seller not found")
    return {"ok": True, "kyc_status": new_status}

@api.get("/admin/orders")
async def admin_orders(_=Depends(require_roles("admin"))):
    return await db.orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)

class CommissionIn(BaseModel):
    rate: float = Field(ge=0, le=100)

@api.get("/admin/commission")
async def admin_get_commission(_=Depends(require_roles("admin"))):
    return {"commission_rate": await get_commission_rate()}

@api.post("/admin/commission")
async def admin_set_commission(body: CommissionIn, _=Depends(require_roles("admin"))):
    await set_commission_rate(body.rate)
    return {"commission_rate": body.rate}

@api.get("/admin/payouts")
async def admin_payouts(status: Optional[str] = None, _=Depends(require_roles("admin"))):
    filt: dict = {}
    if status in ("pending", "paid"):
        filt["status"] = status
    return await db.payouts.find(filt, {"_id": 0}).sort("created_at", -1).to_list(500)

@api.post("/admin/payouts/{pid}/pay")
async def admin_mark_payout_paid(pid: str, _=Depends(require_roles("admin"))):
    p = await db.payouts.find_one({"id": pid})
    if not p:
        raise HTTPException(status_code=404, detail="Payout not found")
    if p.get("status") == "paid":
        raise HTTPException(status_code=400, detail="Payout already paid")
    await db.payouts.update_one({"id": pid}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    return {"ok": True, "status": "paid"}

# ---------- Seller earnings ----------
@api.get("/seller/earnings")
async def seller_earnings(seller=Depends(require_roles("seller"))):
    orders = await db.orders.find({"seller_ids": seller["id"]}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    total_revenue = 0.0
    this_month = 0.0
    delivered_revenue = 0.0
    now = datetime.now(timezone.utc)
    month_key = now.strftime("%Y-%m")
    # last-30-days revenue bucketed by day
    days: dict = {}
    for i in range(30):
        k = (now - timedelta(days=29 - i)).strftime("%Y-%m-%d")
        days[k] = 0.0
    orders_count = 0
    for o in orders:
        seller_line = 0.0
        for it in o.get("items", []):
            if it.get("seller_id") == seller["id"]:
                seller_line += float(it["price"]) * int(it["qty"])
        if seller_line <= 0:
            continue
        total_revenue += seller_line
        orders_count += 1
        try:
            created = datetime.fromisoformat(o["created_at"])
        except Exception:
            continue
        if created.strftime("%Y-%m") == month_key:
            this_month += seller_line
        if o.get("status") == "delivered":
            delivered_revenue += seller_line
        dk = created.strftime("%Y-%m-%d")
        if dk in days:
            days[dk] += seller_line
    avg_order_value = round(total_revenue / orders_count, 2) if orders_count else 0.0
    pending_payout = 0.0
    pending_items = await db.payouts.find({"seller_id": seller["id"], "status": "pending"}, {"amount": 1, "_id": 0}).to_list(1000)
    for p in pending_items:
        pending_payout += float(p.get("amount", 0.0))
    return {
        "total_revenue": round(total_revenue, 2),
        "this_month": round(this_month, 2),
        "delivered_revenue": round(delivered_revenue, 2),
        "pending_payout": round(pending_payout, 2),
        "orders_count": orders_count,
        "avg_order_value": avg_order_value,
        "revenue_by_day": [{"date": d, "revenue": round(v, 2)} for d, v in days.items()],
    }

# ---------- Admin: Product approval ----------
class ProductApprovalIn(BaseModel):
    approve: bool
    note: Optional[str] = None

@api.get("/admin/products")
async def admin_list_products(_admin=Depends(require_roles("admin")), status_filter: Optional[str] = None):
    filt: dict = {}
    if status_filter in ("pending", "approved", "rejected"):
        filt["approval_status"] = status_filter
    items = await db.products.find(filt, {"_id": 0}).sort("created_at", -1).to_list(500)
    return items

@api.post("/admin/products/{pid}/approval")
async def admin_product_approval(pid: str, body: ProductApprovalIn, _admin=Depends(require_roles("admin"))):
    p = await db.products.find_one({"id": pid})
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    new_status = "approved" if body.approve else "rejected"
    upd = {"approval_status": new_status, "approval_note": body.note or "", "approval_updated_at": now_iso()}
    await db.products.update_one({"id": pid}, {"$set": upd})
    # notify seller
    try:
        title = "Product approved" if body.approve else "Product rejected"
        msg = f"{p.get('title')}: {body.note or ('Now live on the marketplace.' if body.approve else 'Please review and resubmit.')}"
        await push_notification(p.get("seller_id"), title, msg, "system", pid)
    except Exception:
        pass
    return {"ok": True, "approval_status": new_status}

# ---------- Admin: Users ----------
@api.get("/admin/users")
async def admin_list_users(_admin=Depends(require_roles("admin")), role: Optional[str] = None, q: Optional[str] = None):
    filt: dict = {}
    if role in ("customer", "seller", "admin"):
        filt["role"] = role
    if q:
        filt["$or"] = [
            {"email": {"$regex": q, "$options": "i"}},
            {"name": {"$regex": q, "$options": "i"}},
            {"store_name": {"$regex": q, "$options": "i"}},
        ]
    users = await db.users.find(filt, {"password_hash": 0, "_id": 0, "email_verify_token": 0, "password_reset_token": 0}).sort("created_at", -1).to_list(500)
    return users

@api.post("/admin/users/{uid}/toggle-active")
async def admin_toggle_user_active(uid: str, _admin=Depends(require_roles("admin"))):
    u = await db.users.find_one({"id": uid})
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    new_active = not bool(u.get("is_active", True))
    await db.users.update_one({"id": uid}, {"$set": {"is_active": new_active}})
    return {"ok": True, "is_active": new_active}

# ---------- Admin: Categories ----------
class CategoryIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    icon: Optional[str] = ""
    image_url: Optional[str] = ""

@api.post("/admin/categories")
async def admin_create_category(body: CategoryIn, _admin=Depends(require_roles("admin"))):
    cid = str(uuid.uuid4())
    doc = {"id": cid, "name": body.name, "icon": body.icon or "", "image_url": body.image_url or "", "created_at": now_iso()}
    await db.categories.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/admin/categories/{cid}")
async def admin_update_category(cid: str, body: CategoryIn, _admin=Depends(require_roles("admin"))):
    r = await db.categories.update_one({"id": cid}, {"$set": {"name": body.name, "icon": body.icon or "", "image_url": body.image_url or "", "updated_at": now_iso()}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    doc = await db.categories.find_one({"id": cid}, {"_id": 0})
    return doc

@api.delete("/admin/categories/{cid}")
async def admin_delete_category(cid: str, _admin=Depends(require_roles("admin"))):
    # Guard: refuse delete if products still reference this category
    ref_count = await db.products.count_documents({"category_id": cid})
    if ref_count > 0:
        raise HTTPException(status_code=400, detail=f"Cannot delete: {ref_count} product(s) use this category")
    r = await db.categories.delete_one({"id": cid})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    return {"ok": True}

# ---------- Admin: Reports ----------
@api.get("/admin/reports")
async def admin_reports(_admin=Depends(require_roles("admin"))):
    orders = await db.orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)
    total_revenue = sum(float(o.get("total", 0)) for o in orders)
    status_breakdown: dict = {"placed": 0, "shipped": 0, "delivered": 0, "cancelled": 0}
    now = datetime.now(timezone.utc)
    days: dict = {(now - timedelta(days=29 - i)).strftime("%Y-%m-%d"): 0.0 for i in range(30)}
    seller_totals: dict = {}
    product_totals: dict = {}
    for o in orders:
        st = o.get("status") or "placed"
        if st in status_breakdown:
            status_breakdown[st] += 1
        try:
            dk = datetime.fromisoformat(o["created_at"]).strftime("%Y-%m-%d")
            if dk in days:
                days[dk] += float(o.get("total", 0))
        except Exception:
            pass
        for it in o.get("items", []):
            sid = it.get("seller_id")
            if sid:
                seller_totals.setdefault(sid, {"seller_name": it.get("seller_name") or "Seller", "revenue": 0.0, "units": 0})
                seller_totals[sid]["revenue"] += float(it.get("price", 0)) * int(it.get("qty", 0))
                seller_totals[sid]["units"] += int(it.get("qty", 0))
            pid = it.get("product_id")
            if pid:
                product_totals.setdefault(pid, {"product_title": it.get("title") or "Product", "revenue": 0.0, "units": 0})
                product_totals[pid]["revenue"] += float(it.get("price", 0)) * int(it.get("qty", 0))
                product_totals[pid]["units"] += int(it.get("qty", 0))
    top_sellers = sorted(
        [{"seller_id": k, **v, "revenue": round(v["revenue"], 2)} for k, v in seller_totals.items()],
        key=lambda x: x["revenue"], reverse=True,
    )[:5]
    top_products = sorted(
        [{"product_id": k, **v, "revenue": round(v["revenue"], 2)} for k, v in product_totals.items()],
        key=lambda x: x["units"], reverse=True,
    )[:5]
    return {
        "total_revenue": round(total_revenue, 2),
        "orders_count": len(orders),
        "avg_order_value": round(total_revenue / len(orders), 2) if orders else 0.0,
        "status_breakdown": status_breakdown,
        "revenue_by_day": [{"date": d, "revenue": round(v, 2)} for d, v in days.items()],
        "top_sellers": top_sellers,
        "top_products": top_products,
    }

# ---------- Email verification ----------
class VerifyEmailIn(BaseModel):
    token: str

class ResendVerifyIn(BaseModel):
    email: EmailStr

@api.post("/auth/verify-email")
async def verify_email(body: VerifyEmailIn):
    u = await db.users.find_one({"email_verify_token": body.token})
    if not u:
        raise HTTPException(status_code=400, detail="Invalid or already-used verification link")
    if is_iso_expired(u.get("email_verify_expires")):
        raise HTTPException(status_code=400, detail="Verification link expired. Request a new one.")
    await db.users.update_one(
        {"id": u["id"]},
        {"$set": {"email_verified": True}, "$unset": {"email_verify_token": "", "email_verify_expires": ""}},
    )
    await push_notification(u["id"], "Email verified", "Your email has been verified successfully.", "system")
    return {"ok": True, "email": u["email"]}

@api.post("/auth/verify-email/resend")
async def resend_verify(body: ResendVerifyIn):
    u = await db.users.find_one({"email": body.email.lower()})
    # Always return ok to avoid enumeration
    if not u or u.get("email_verified"):
        return {"ok": True}
    verify_token = gen_url_token()
    await db.users.update_one(
        {"id": u["id"]},
        {"$set": {"email_verify_token": verify_token, "email_verify_expires": iso_after(hours=EMAIL_TOKEN_TTL_HOURS)}},
    )
    link = f"{FRONTEND_URL}/verify-email?token={verify_token}" if FRONTEND_URL else f"/verify-email?token={verify_token}"
    await mock_send_email(u["email"], "Verify your Mewada Mart email", f"Hi {u['name']}, verify your email.", link)
    return {"ok": True, "mock_link": link}

# ---------- Forgot / Reset password ----------
class ForgotPasswordIn(BaseModel):
    email: EmailStr

class ResetPasswordIn(BaseModel):
    token: str
    new_password: str = Field(min_length=6)

@api.post("/auth/forgot-password")
async def forgot_password(body: ForgotPasswordIn):
    u = await db.users.find_one({"email": body.email.lower()})
    # Always return ok to avoid enumeration
    if not u:
        return {"ok": True}
    reset_token = gen_url_token()
    await db.users.update_one(
        {"id": u["id"]},
        {"$set": {"password_reset_token": reset_token, "password_reset_expires": iso_after(hours=RESET_TOKEN_TTL_HOURS)}},
    )
    link = f"{FRONTEND_URL}/reset-password?token={reset_token}" if FRONTEND_URL else f"/reset-password?token={reset_token}"
    await mock_send_email(u["email"], "Reset your Mewada Mart password", f"Hi {u['name']}, reset your password within 1 hour.", link)
    # Return mock_link for dev; remove when real email is wired.
    return {"ok": True, "mock_link": link}

@api.post("/auth/reset-password")
async def reset_password(body: ResetPasswordIn):
    u = await db.users.find_one({"password_reset_token": body.token})
    if not u:
        raise HTTPException(status_code=400, detail="Invalid or already-used reset link")
    if is_iso_expired(u.get("password_reset_expires")):
        raise HTTPException(status_code=400, detail="Reset link expired. Request a new one.")
    await db.users.update_one(
        {"id": u["id"]},
        {"$set": {
            "password_hash": hash_password(body.new_password),
            "failed_login_attempts": 0,
            "locked_until": None,
        }, "$unset": {"password_reset_token": "", "password_reset_expires": ""}},
    )
    await push_notification(u["id"], "Password changed", "Your password was reset successfully.", "system")
    return {"ok": True}

@api.post("/auth/logout")
async def logout(_user=Depends(get_current_user)):
    # Stateless JWT — client drops the token. Endpoint returns ok for symmetry.
    return {"ok": True}

# ---------- Addresses ----------
class AddressIn(BaseModel):
    label: str = Field(min_length=1, max_length=40)  # Home / Office / Other
    name: str = Field(min_length=1, max_length=80)
    phone: str = Field(min_length=10, max_length=15)
    line1: str = Field(min_length=1, max_length=200)
    line2: Optional[str] = ""
    city: str = Field(min_length=1, max_length=80)
    state: str = Field(min_length=1, max_length=80)
    pincode: str = Field(min_length=5, max_length=10)
    is_default: bool = False

@api.get("/addresses")
async def list_addresses(user=Depends(get_current_user)):
    docs = await db.addresses.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return docs

@api.post("/addresses")
async def create_address(body: AddressIn, user=Depends(get_current_user)):
    aid = str(uuid.uuid4())
    if body.is_default:
        await db.addresses.update_many({"user_id": user["id"]}, {"$set": {"is_default": False}})
    doc = {"id": aid, "user_id": user["id"], **body.model_dump(), "created_at": now_iso()}
    await db.addresses.insert_one(doc)
    doc.pop("_id", None)
    return doc

@api.put("/addresses/{aid}")
async def update_address(aid: str, body: AddressIn, user=Depends(get_current_user)):
    existing = await db.addresses.find_one({"id": aid, "user_id": user["id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Address not found")
    if body.is_default:
        await db.addresses.update_many({"user_id": user["id"]}, {"$set": {"is_default": False}})
    await db.addresses.update_one({"id": aid}, {"$set": {**body.model_dump(), "updated_at": now_iso()}})
    doc = await db.addresses.find_one({"id": aid}, {"_id": 0})
    return doc

@api.delete("/addresses/{aid}")
async def delete_address(aid: str, user=Depends(get_current_user)):
    r = await db.addresses.delete_one({"id": aid, "user_id": user["id"]})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Address not found")
    return {"ok": True}

# ---------- Notifications ----------
@api.get("/notifications")
async def list_notifications(user=Depends(get_current_user), unread_only: bool = False):
    filt: dict = {"user_id": user["id"]}
    if unread_only:
        filt["read"] = False
    docs = await db.notifications.find(filt, {"_id": 0}).sort("created_at", -1).to_list(200)
    unread = await db.notifications.count_documents({"user_id": user["id"], "read": False})
    return {"items": docs, "unread": unread}

@api.post("/notifications/{nid}/read")
async def mark_notification_read(nid: str, user=Depends(get_current_user)):
    r = await db.notifications.update_one({"id": nid, "user_id": user["id"]}, {"$set": {"read": True}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    return {"ok": True}

@api.post("/notifications/read-all")
async def mark_all_notifications_read(user=Depends(get_current_user)):
    r = await db.notifications.update_many({"user_id": user["id"], "read": False}, {"$set": {"read": True}})
    return {"ok": True, "updated": r.modified_count}

# ---------- Root ----------
@api.get("/")
async def root():
    return {"app": "Mewada Mart", "status": "ok"}

# ---------- Admin action audit middleware ----------
@app.middleware("http")
async def admin_action_logger(request, call_next):
    try:
        path = request.url.path
        # Only log admin-area requests to keep audit size reasonable
        if path.startswith("/api/admin") or path.startswith("/api/ai") or path.startswith("/api/fraud") or path.startswith("/api/settings") or path.startswith("/api/roles") or path.startswith("/api/notifications"):
            auth = request.headers.get("authorization") or ""
            admin_id = None
            role = None
            if auth.startswith("Bearer "):
                payload = decode_token(auth[7:])
                if payload:
                    admin_id = payload.get("user_id")
                    role = payload.get("role")
            await db.audit_logs.insert_one({
                "id": str(uuid.uuid4()),
                "admin_id": admin_id,
                "path": path,
                "method": request.method,
                "role": role,
                "query": str(request.url.query)[:500],
                "created_at": now_iso(),
            })
    except Exception:
        pass
    return await call_next(request)


# ---------- Helper: record admin action (call from endpoints when needed) ----------
async def log_admin_action(admin_id: Optional[str], action: str, details: Optional[dict] = None):
    try:
        await db.audit_logs.insert_one({
            "id": str(uuid.uuid4()),
            "admin_id": admin_id,
            "action": action,
            "details": details or {},
            "created_at": now_iso(),
        })
    except Exception:
        pass


# ---------- Finance & Wallet Center ----------
@api.get("/admin/finance/summary")
async def admin_finance_summary(_=Depends(require_roles("finance_admin", "admin"))):
    orders = await db.orders.find({}, {"_id": 0, "total": 1, "created_at": 1}).to_list(2000)
    total_revenue = round(sum(float(o.get("total", 0)) for o in orders), 2)
    payouts_pending = await db.payouts.count_documents({"status": "pending"})
    refunds_pending = await db.returns.count_documents({"status": "requested"})
    wallet_total = 0.0
    coins = await db.coins.find({}, {"_id": 0, "balance": 1}).to_list(1000)
    for c in coins:
        wallet_total += float(c.get("balance", 0))
    return {"total_revenue": total_revenue, "payouts_pending": payouts_pending, "refunds_pending": refunds_pending, "coins_total": round(wallet_total, 2)}


@api.post("/admin/payouts/auto-settle")
async def admin_payouts_auto_settle(_=Depends(require_roles("finance_admin", "admin"))):
    # Auto-settle payouts older than configured days (default 3)
    cfg = await db.settings.find_one({"key": "payout_auto_after_days"})
    days = int(cfg["value"]) if cfg and isinstance(cfg.get("value"), int) else 3
    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    res = await db.payouts.update_many({"status": "pending", "delivered_at": {"$lt": cutoff.isoformat()}}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    return {"ok": True, "auto_settled": res.modified_count}


# ---------- Commission Management (overrides & scheduling) ----------
@api.get("/admin/commission/overrides")
async def admin_commission_overrides(_=Depends(require_roles("admin", "finance_admin"))):
    items = await db.commission_overrides.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return items

class CommissionOverrideIn(BaseModel):
    type: str  # "category" or "seller"
    target_id: str
    rate: float = Field(ge=0, le=100)
    effective_from: Optional[str] = None

@api.post("/admin/commission/overrides")
async def admin_create_commission_override(body: CommissionOverrideIn, admin=Depends(require_roles("admin", "finance_admin"))):
    oid = str(uuid.uuid4())
    doc = {"id": oid, "type": body.type, "target_id": body.target_id, "rate": round(body.rate, 2), "effective_from": body.effective_from or now_iso(), "created_at": now_iso(), "created_by": admin["id"]}
    await db.commission_overrides.insert_one(doc)
    await db.commission_history.insert_one({"id": str(uuid.uuid4()), "override_id": oid, "rate": doc["rate"], "applied_at": doc["effective_from"], "created_by": admin["id"]})
    await log_admin_action(admin.get("id"), "create_commission_override", {"override_id": oid})
    return doc

@api.delete("/admin/commission/overrides/{oid}")
async def admin_delete_commission_override(oid: str, admin=Depends(require_roles("admin", "finance_admin"))):
    r = await db.commission_overrides.delete_one({"id": oid})
    if r.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Override not found")
    await log_admin_action(admin.get("id"), "delete_commission_override", {"override_id": oid})
    return {"ok": True}

class CommissionScheduleIn(BaseModel):
    rate: float = Field(ge=0, le=100)
    start_at: str

@api.post("/admin/commission/schedule")
async def admin_schedule_commission(body: CommissionScheduleIn, admin=Depends(require_roles("admin", "finance_admin"))):
    doc = {"id": str(uuid.uuid4()), "rate": round(body.rate, 2), "start_at": body.start_at, "created_at": now_iso(), "created_by": admin["id"]}
    await db.commission_schedule.insert_one(doc)
    await log_admin_action(admin.get("id"), "schedule_commission", {"schedule_id": doc["id"]})
    return doc


# ---------- Fraud Detection Center ----------
@api.get("/admin/fraud/summary")
async def admin_fraud_summary(_=Depends(require_roles("admin", "support_admin"))):
    # Suspicious orders: high-value (top 1%)
    orders = await db.orders.find({}, {"_id": 0, "id": 1, "total": 1, "user_id": 1, "created_at": 1}).to_list(2000)
    totals = sorted([float(o.get("total", 0)) for o in orders])
    threshold = totals[int(len(totals) * 0.99)] if totals else 99999
    suspicious_orders = [o for o in orders if float(o.get("total", 0)) >= threshold]
    # Users with many returns
    ret_agg = await db.returns.aggregate([
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
        {"$match": {"count": {"$gte": 3}}},
        {"$limit": 100}
    ]).to_list(100)
    return {"suspicious_orders_count": len(suspicious_orders), "suspicious_orders": suspicious_orders[:50], "users_with_many_returns": ret_agg}

@api.get("/admin/fraud/review-queue")
async def admin_fraud_review_queue(_=Depends(require_roles("support_admin", "admin"))):
    # Return orders flagged for manual review (placed into fraud_flags collection)
    flags = await db.fraud_flags.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return flags

@api.post("/admin/fraud/flag")
async def admin_fraud_flag(order_id: str, reason: str, admin=Depends(require_roles("support_admin", "admin"))):
    fid = str(uuid.uuid4())
    doc = {"id": fid, "order_id": order_id, "reason": reason, "flagged_by": admin["id"], "created_at": now_iso(), "status": "open"}
    await db.fraud_flags.insert_one(doc)
    await log_admin_action(admin.get("id"), "flag_fraud_order", {"order_id": order_id, "flag_id": fid})
    return {"ok": True, "flag_id": fid}


# ---------- AI Control Center ----------
@api.get("/admin/ai/config")
async def admin_ai_get_config(_=Depends(require_roles("admin", "operations_admin"))):
    cfg = await db.settings.find_one({"key": "ai_config"})
    return cfg.get("value") if cfg else {"recommendations_enabled": True, "sampling_rate": 1.0}

@api.post("/admin/ai/config")
async def admin_ai_set_config(body: dict, admin=Depends(require_roles("admin", "operations_admin"))):
    await db.settings.update_one({"key": "ai_config"}, {"$set": {"value": body, "updated_at": now_iso()}}, upsert=True)
    await log_admin_action(admin.get("id"), "update_ai_config", {"config": body})
    return {"ok": True}

@api.get("/admin/ai/logs")
async def admin_ai_logs(_=Depends(require_roles("admin", "operations_admin"))):
    logs = await db.ai_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return logs


# ---------- Notification Center ----------
class NotifyIn(BaseModel):
    audience: str  # all, users, sellers, selected
    user_ids: Optional[List[str]] = None
    title: str
    body: str
    ntype: Optional[str] = "system"

@api.post("/admin/notifications/send")
async def admin_send_notification(body: NotifyIn, admin=Depends(require_roles("admin", "marketing_admin", "support_admin"))):
    sent = 0
    if body.audience == "all":
        # send to all users
        async for u in db.users.find({}, {"id": 1}):
            await push_notification(u["id"], body.title, body.body, body.ntype)
            sent += 1
    elif body.audience == "sellers":
        async for u in db.users.find({"role": "seller"}, {"id": 1}):
            await push_notification(u["id"], body.title, body.body, body.ntype)
            sent += 1
    elif body.audience == "selected" and body.user_ids:
        for uid in body.user_ids:
            await push_notification(uid, body.title, body.body, body.ntype)
            sent += 1
    else:
        raise HTTPException(status_code=400, detail="Invalid audience")
    await log_admin_action(admin.get("id"), "send_notification", {"audience": body.audience, "sent": sent})
    return {"ok": True, "sent": sent}

@api.get("/admin/notifications/history")
async def admin_notifications_history(_=Depends(require_roles("admin", "marketing_admin"))):
    items = await db.notifications.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return items


# ---------- Business Intelligence Dashboard ----------
@api.get("/admin/bi")
async def admin_bi(_=Depends(require_roles("admin", "operations_admin"))):
    orders = await db.orders.find({}, {"_id": 0}).to_list(5000)
    # Category-wise
    cat_totals: dict = {}
    for o in orders:
        for it in o.get("items", []):
            cid = it.get("category_id") or it.get("category_id")
            cid = cid or "unknown"
            cat_totals.setdefault(cid, {"revenue": 0.0, "units": 0})
            cat_totals[cid]["revenue"] += float(it.get("price", 0)) * int(it.get("qty", 0))
            cat_totals[cid]["units"] += int(it.get("qty", 0))
    top_categories = sorted([{"category_id": k, **v} for k, v in cat_totals.items()], key=lambda x: x["revenue"], reverse=True)[:10]
    # Return/refund analysis
    returns = await db.returns.find({}, {"_id": 0}).to_list(2000)
    total_returns = len(returns)
    total_refund_amount = round(sum(float(r.get("refund_amount", 0)) for r in returns), 2)
    return {"top_categories": top_categories, "total_returns": total_returns, "total_refund_amount": total_refund_amount}


# ---------- Audit & Activity Logs ----------
@api.get("/admin/audit/logs")
async def admin_audit_logs(_=Depends(require_roles("admin"))):
    logs = await db.audit_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return logs

@api.post("/admin/audit/export")
async def admin_audit_export(_=Depends(require_roles("admin"))):
    logs = await db.audit_logs.find({}, {"_id": 0}).to_list(5000)
    import json, io
    buf = io.BytesIO()
    buf.write(json.dumps(logs, default=str).encode('utf-8'))
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/json", headers={"Content-Disposition": 'attachment; filename="audit_logs.json"'})


# ---------- Role-Based Admin Access ----------
class RoleIn(BaseModel):
    key: str
    permissions: List[str]

@api.post("/admin/roles")
async def admin_create_role(body: RoleIn, _=Depends(require_roles("super_admin", "admin"))):
    await db.admin_roles.update_one({"key": body.key}, {"$set": {"permissions": body.permissions, "updated_at": now_iso()}}, upsert=True)
    return {"ok": True, "role": body.key}

@api.get("/admin/roles")
async def admin_list_roles(_=Depends(require_roles("admin"))):
    roles = await db.admin_roles.find({}, {"_id": 0}).to_list(100)
    return roles

@api.post("/admin/users/{uid}/assign-role")
async def admin_assign_role(uid: str, body: dict, admin=Depends(require_roles("super_admin", "admin"))):
    # body: {"admin_role": "finance_admin"}
    if not body.get("admin_role"):
        raise HTTPException(status_code=400, detail="admin_role required")
    r = await db.users.update_one({"id": uid, "role": "admin"}, {"$set": {"admin_role": body.get("admin_role")}})
    if r.matched_count == 0:
        raise HTTPException(status_code=404, detail="Admin user not found")
    await log_admin_action(admin.get("id"), "assign_admin_role", {"target": uid, "role": body.get("admin_role")})
    return {"ok": True}


# ---------- System Configuration ----------
@api.get("/admin/settings")
async def admin_get_settings(_=Depends(require_roles("admin"))):
    docs = await db.settings.find({}, {"_id": 0}).to_list(500)
    return {d["key"]: d.get("value") for d in docs}

@api.post("/admin/settings")
async def admin_set_setting(body: dict, admin=Depends(require_roles("admin"))):
    # body: {"key": "delivery_charge", "value": 50}
    key = body.get("key")
    if not key:
        raise HTTPException(status_code=400, detail="key required")
    await db.settings.update_one({"key": key}, {"$set": {"value": body.get("value"), "updated_at": now_iso()}}, upsert=True)
    await log_admin_action(admin.get("id"), "set_setting", {"key": key, "value": body.get("value")})
    return {"ok": True}


# ---------- Backup & Recovery (simple JSON export/restore) ----------
@api.get("/admin/backup/export")
async def admin_backup_export(_=Depends(require_roles("admin"))):
    import json, io
    data = {}
    for col in ("users", "products", "orders", "categories", "settings", "payouts", "returns"):
        docs = await db[col].find({}, {"_id": 0}).to_list(10000)
        data[col] = docs
    buf = io.BytesIO()
    buf.write(json.dumps(data, default=str).encode('utf-8'))
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/json", headers={"Content-Disposition": 'attachment; filename="mewada_backup.json"'})

@api.post("/admin/backup/restore")
async def admin_backup_restore(body: dict, _=Depends(require_roles("super_admin"))):
    # body: {"users": [...], "orders": [...]} — this will upsert by id keys
    for col, docs in body.items():
        if not isinstance(docs, list):
            continue
        for d in docs:
            if not isinstance(d, dict) or not d.get("id"):
                continue
            await db[col].update_one({"id": d["id"]}, {"$set": d}, upsert=True)
    return {"ok": True}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

# ---------- Idempotent seeding ----------
DEMO = {
    "admin": {"email": "admin@mewadamart.com", "password": "Admin@123", "name": "Platform Admin", "role": "admin"},
    "seller": {"email": "seller@mewadamart.com", "password": "Seller@123", "name": "Ramesh Mewada", "role": "seller",
               "store_name": "Mewada Fashion Store", "aadhaar": "123456789012", "pan": "ABCDE1234F",
               "kyc_status": "approved"},
    "customer": {"email": "customer@mewadamart.com", "password": "Customer@123", "name": "Priya Sharma", "role": "customer"},
}

CATEGORIES = [
    {"id": "cat-fashion",   "name": "Fashion",     "icon": "shirt"},
    {"id": "cat-beauty",    "name": "Beauty",      "icon": "sparkles"},
    {"id": "cat-home",      "name": "Home Decor",  "icon": "home"},
    {"id": "cat-electronics","name": "Electronics","icon": "phone-portrait"},
    {"id": "cat-grocery",   "name": "Grocery",     "icon": "basket"},
]

SEED_PRODUCTS = [
    {"title": "Minimal White Dress", "price": 1499, "category_id": "cat-fashion",
     "image_url": "https://images.unsplash.com/photo-1666358060494-8b676cc94be7?w=800",
     "description": "Handcrafted minimal white dress, breathable cotton, perfect for summer."},
    {"title": "Styled Casual Outfit", "price": 2299, "category_id": "cat-fashion",
     "image_url": "https://images.unsplash.com/photo-1467043237213-65f2da53396f?w=800",
     "description": "Elegant casual outfit — versatile styling for everyday wear."},
    {"title": "Signature Perfume 50ml", "price": 1899, "category_id": "cat-beauty",
     "image_url": "https://images.pexels.com/photos/27274783/pexels-photo-27274783.jpeg?w=800",
     "description": "Long-lasting signature fragrance with warm floral notes."},
    {"title": "Wooden Decor Ornament", "price": 799, "category_id": "cat-home",
     "image_url": "https://images.pexels.com/photos/11507951/pexels-photo-11507951.jpeg?w=800",
     "description": "Handcrafted minimalist wooden ornament for your living space."},
    {"title": "Premium Cotton Kurta", "price": 1299, "category_id": "cat-fashion",
     "image_url": "https://images.unsplash.com/photo-1758522484646-c8694d1784fa?w=800",
     "description": "Traditional premium cotton kurta with modern minimal cut."},
    {"title": "Wireless Earbuds Pro", "price": 3499, "category_id": "cat-electronics",
     "image_url": "https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=800",
     "description": "Studio-quality wireless earbuds with active noise cancellation."},
]

@app.on_event("startup")
async def seed():
    # ensure indexes
    await db.users.create_index("email", unique=True)
    await db.users.create_index("id", unique=True)
    await db.products.create_index("id", unique=True)
    await db.orders.create_index("id", unique=True)
    await db.categories.create_index("id", unique=True)
    await db.reviews.create_index("id", unique=True)
    await db.wishlists.create_index("user_id", unique=True)
    await db.coins.create_index("user_id", unique=True)
    await db.addresses.create_index("id", unique=True)
    await db.addresses.create_index("user_id")
    await db.notifications.create_index("id", unique=True)
    await db.notifications.create_index([("user_id", 1), ("created_at", -1)])

    # Seed demo users idempotently
    for key, u in DEMO.items():
        existing = await db.users.find_one({"email": u["email"]})
        if existing:
            continue
        doc = {
            "id": str(uuid.uuid4()),
            "email": u["email"],
            "password_hash": hash_password(u["password"]),
            "name": u["name"],
            "role": u["role"],
            "created_at": now_iso(),
            "is_active": True,
            "email_verified": True,  # seeded demo accounts are pre-verified
            "failed_login_attempts": 0,
            "locked_until": None,
        }
        if u["role"] == "seller":
            doc.update({
                "store_name": u["store_name"],
                "aadhaar": u["aadhaar"],
                "pan": u["pan"],
                "kyc_status": u["kyc_status"],
            })
        await db.users.insert_one(doc)
        
        # Initialize coins for customers
        if u["role"] == "customer":
            await db.coins.insert_one({
                "user_id": doc["id"],
                "balance": 100,  # Welcome bonus
                "transactions": [{
                    "id": str(uuid.uuid4()),
                    "amount": 100,
                    "reason": "welcome_bonus",
                    "created_at": now_iso(),
                }]
            })
        
        logger.info(f"Seeded {key}: {u['email']}")

    # Seed categories
    for c in CATEGORIES:
        await db.categories.update_one({"id": c["id"]}, {"$setOnInsert": c}, upsert=True)

    # Seed products (linked to demo seller)
    seller = await db.users.find_one({"email": DEMO["seller"]["email"]})
    if seller:
        existing_titles = {p["title"] async for p in db.products.find({}, {"title": 1, "_id": 0})}
        for sp in SEED_PRODUCTS:
            if sp["title"] in existing_titles:
                continue
            doc = {
                "id": str(uuid.uuid4()),
                "seller_id": seller["id"],
                "seller_name": seller["store_name"],
                "title": sp["title"],
                "description": sp["description"],
                "price": sp["price"],
                "category_id": sp["category_id"],
                "image_url": sp["image_url"],
                "stock": 25,
                "is_active": True,
                "approval_status": "approved",
                "created_at": now_iso(),
            }
            await db.products.insert_one(doc)
        # Backfill: mark pre-existing products without approval_status as approved
        await db.products.update_many({"approval_status": {"$exists": False}}, {"$set": {"approval_status": "approved"}})
        logger.info("Seed products ensured")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
