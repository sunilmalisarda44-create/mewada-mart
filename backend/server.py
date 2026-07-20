from fastapi import FastAPI, APIRouter, Depends, HTTPException, status, Query, Body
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
import hmac
import hashlib
from pathlib import Path
from pydantic import BaseModel, EmailStr, Field
from typing import List, Optional
from datetime import datetime, timedelta, timezone
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from audit_logger import AuditLogger
from backup_manager import BackupManager

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

MONGO_URL = os.environ['MONGO_URL']
DB_NAME = os.environ['DB_NAME']
JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALGORITHM = os.environ.get('JWT_ALGORITHM', 'HS256')
ACCESS_TOKEN_EXPIRE_MINUTES = int(os.environ.get('ACCESS_TOKEN_EXPIRE_MINUTES', 1440))

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

# Initialize audit logger and backup manager
audit_logger = AuditLogger(db)
backup_manager = BackupManager(db)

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
FRONTEND_URL = os.environ.get('FRONTEND_URL', '')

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

async def send_email(to: str, subject: str, body: str, link: Optional[str] = None):
    """Send email notification. REQUIRES: Email service integration (SendGrid, SES, etc.)\n    For production: Integrate with SendGrid, AWS SES, or similar email service.\n    Currently logs email operations."""
    logging.getLogger(__name__).info(f"[EMAIL] to={to} | subject={subject}")
    if link:
        logging.getLogger(__name__).info(f"[EMAIL] link={link}")
    # TODO: Integrate with real email service for production

async def push_notification(user_id: str, title: str, body: str, ntype: str = "system", ref_id: Optional[str] = None):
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
    name: Optional[str] = None

class ForgotPasswordIn(BaseModel):
    email: EmailStr

class RazorpayCreateIn(BaseModel):
    address: str
    phone: str
    coins_used: float = 0.0
    wallet_used: float = 0.0
    refund_wallet_used: float = 0.0

class RazorpayVerifyIn(BaseModel):
    order_id: str
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    coins_used: float = 0.0
    wallet_used: float = 0.0
    refund_wallet_used: float = 0.0

class AddressIn(BaseModel):
    label: str = "Home"
    name: str
    phone: str
    line1: str
    line2: Optional[str] = None
    city: str
    state: str
    pincode: str
    is_default: bool = False

class AddressOut(AddressIn):
    id: str
    created_at: Optional[str] = None

class UserOut(BaseModel):
    id: str
    email: EmailStr
    name: str
    role: str
    kyc_status: Optional[str] = None
    store_name: Optional[str] = None
    email_verified: bool = False
    phone: Optional[str] = None
    aadhaar: Optional[str] = None
    pan: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account: Optional[str] = None
    ifsc: Optional[str] = None
    coins_balance: float = 0.0
    wallet_balance: float = 0.0
    refund_wallet_balance: float = 0.0
    available_balance: float = 0.0
    pending_balance: float = 0.0

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

class CategoryIn(BaseModel):
    name: str
    icon: Optional[str] = "grid"
    image_url: Optional[str] = None

class ProductIn(BaseModel):
    title: str
    description: str
    price: float
    category_id: str
    image_url: str
    stock: int = 10

class StockUpdateIn(BaseModel):
    stock: int = Field(ge=0)

class CartItemIn(BaseModel):
    product_id: str
    qty: int = 1

class CheckoutIn(BaseModel):
    address: str
    phone: str
    payment_method: str = "razorpay"
    coupon_code: Optional[str] = None
    coins_used: float = 0.0
    wallet_used: float = 0.0
    refund_wallet_used: float = 0.0

class OrderStatusIn(BaseModel):
    status: str

class ReturnIn(BaseModel):
    order_id: str
    reason: str
    item_product_ids: Optional[List[str]] = None

class WishlistItemIn(BaseModel):
    product_id: str

class ReviewIn(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str = Field(max_length=500)

class CoinsTransactionIn(BaseModel):
    amount: int
    reason: str

class CouponIn(BaseModel):
    code: str
    discount_type: str = Field("percentage", pattern="^(percentage|fixed)$")
    discount_value: float = Field(gt=0)
    expires_at: Optional[str] = None
    active: bool = True
    usage_limit: Optional[int] = None

class BannerIn(BaseModel):
    title: str
    subtitle: Optional[str] = None
    image_url: str
    target_url: Optional[str] = None
    active: bool = True
    priority: int = 0

class WalletAdjustmentIn(BaseModel):
    user_id: str
    amount: float
    reason: str
    currency: str = "coins"

class PayoutRequestIn(BaseModel):
    amount: float
    note: Optional[str] = None

class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6)

class UserUpdateIn(BaseModel):
    name: Optional[str] = None
    store_name: Optional[str] = None
    phone: Optional[str] = None
    aadhaar: Optional[str] = None
    pan: Optional[str] = None
    bank_name: Optional[str] = None
    bank_account: Optional[str] = None
    ifsc: Optional[str] = None

class RefundIn(BaseModel):
    note: Optional[str] = None

class KYCDecisionIn(BaseModel):
    approve: bool
    note: Optional[str] = None

class BrandIn(BaseModel):
    name: str
    logo_url: Optional[str] = None
    description: Optional[str] = None

class InventoryIn(BaseModel):
    product_id: str
    quantity: int = Field(ge=0)
    warehouse: Optional[str] = "default"

class GSTReportIn(BaseModel):
    start_date: str
    end_date: str
    gstin: Optional[str] = None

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
        if user.get("role") in roles:
            return user
        if "admin" in roles and user.get("role") == "admin":
            return user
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
        aadhaar=u.get("aadhaar"),
        pan=u.get("pan"),
        bank_name=u.get("bank_name"),
        bank_account=u.get("bank_account"),
        ifsc=u.get("ifsc"),
        coins_balance=float(u.get("coins_balance", 0.0)),
        wallet_balance=float(u.get("wallet_balance", 0.0)),
        refund_wallet_balance=float(u.get("refund_wallet_balance", 0.0)),
        available_balance=float(u.get("available_balance", 0.0)),
        pending_balance=float(u.get("pending_balance", 0.0)),
    )

async def get_wallet_summary(user_id: str):
    user = await get_user_by_id(user_id)
    if not user:
        return None
    return {
        "coins_balance": float(user.get("coins_balance", 0.0)),
        "wallet_balance": float(user.get("wallet_balance", 0.0)),
        "refund_wallet_balance": float(user.get("refund_wallet_balance", 0.0)),
        "available_balance": float(user.get("available_balance", 0.0)),
        "pending_balance": float(user.get("pending_balance", 0.0)),
    }

async def create_wallet_transaction(user_id: str, amount: float, currency: str, txn_type: str, reason: str, related_id: Optional[str] = None, meta: Optional[dict] = None):
    if currency not in {"coins", "wallet", "refund", "available", "pending"}:
        raise ValueError("Unsupported currency for wallet transaction")
    user = await get_user_by_id(user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    balance_field = {
        "coins": "coins_balance",
        "wallet": "wallet_balance",
        "refund": "refund_wallet_balance",
        "available": "available_balance",
        "pending": "pending_balance",
    }[currency]
    current_balance = float(user.get(balance_field, 0.0))
    new_balance = round(current_balance + float(amount), 2)
    if new_balance < 0:
        raise HTTPException(status_code=400, detail="Insufficient balance")
    await db.users.update_one({"id": user_id}, {"$set": {balance_field: new_balance}})
    txn = {
        "id": f"wallet_txn_{uuid.uuid4().hex[:12]}",
        "user_id": user_id,
        "currency": currency,
        "amount": round(float(amount), 2),
        "type": txn_type,
        "reason": reason,
        "balance_after": new_balance,
        "related_id": related_id,
        "meta": meta or {},
        "created_at": now_iso(),
    }
    await db.wallet_transactions.insert_one(txn)
    return txn

async def list_wallet_transactions(user_id: str, currency: Optional[str] = None):
    query = {"user_id": user_id}
    if currency:
        query["currency"] = currency
    txns = await db.wallet_transactions.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    return txns

# ---------- Core backend helpers ----------

def normalize_email(email: str) -> str:
    return email.strip().lower()

async def get_user_by_email(email: str):
    user = await db.users.find_one({"email": normalize_email(email)})
    if user:
        user.pop("_id", None)
    return user

async def get_product_by_id(product_id: str):
    product = await db.products.find_one({"id": product_id})
    if product:
        product.pop("_id", None)
    return product

async def get_category_by_id(category_id: str):
    category = await db.categories.find_one({"id": category_id})
    if category:
        category.pop("_id", None)
    return category

async def get_user_by_id(user_id: str):
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    return user

async def enrich_product(product: dict):
    if not product:
        return None
    product.pop("_id", None)
    seller = await get_user_by_id(product.get("seller_id"))
    if seller:
        product["seller_name"] = seller.get("name")
    return product

async def get_order_by_id(order_id: str):
    order = await db.orders.find_one({"id": order_id})
    if order:
        order.pop("_id", None)
    return order

async def get_setting(key: str, default=None):
    rec = await db.settings.find_one({"key": key})
    if rec and "value" in rec:
        return rec["value"]
    return default

async def list_all_settings():
    settings = await db.settings.find({}, {"_id": 0}).to_list(length=None)
    result = {}
    for setting in settings:
        if setting.get("key"):
            result[setting["key"]] = setting.get("value")
    return result

async def get_coupon(code: str):
    return await db.coupons.find_one({"code": code.upper(), "active": True}, {"_id": 0})

async def validate_coupon(code: str):
    coupon = await get_coupon(code)
    if not coupon:
        return None
    if coupon.get("expires_at"):
        try:
            if datetime.fromisoformat(coupon["expires_at"]) < datetime.now(timezone.utc):
                return None
        except Exception:
            return None
    if coupon.get("usage_limit") is not None and coupon["usage_limit"] <= 0:
        return None
    return coupon

async def apply_coupon(total: float, coupon: dict):
    discount = 0.0
    if coupon["discount_type"] == "percentage":
        discount = total * (coupon["discount_value"] / 100.0)
    else:
        discount = coupon["discount_value"]
    discount = min(discount, total)
    return round(total - discount, 2), round(discount, 2)

async def adjust_coupon_usage(code: str, amount: int = -1):
    await db.coupons.update_one({"code": code.upper()}, {"$inc": {"usage_limit": amount}})

def strip_mongo_id(doc: dict):
    if isinstance(doc, dict):
        doc.pop("_id", None)
    return doc

async def get_or_create_cart(user_id: str):
    cart = await db.carts.find_one({"user_id": user_id})
    if not cart:
        cart = {"user_id": user_id, "items": []}
        await db.carts.insert_one(cart)
    # strip internal _id before returning
    cart.pop("_id", None)
    return cart

async def calculate_cart(cart):
    items = []
    total = 0.0
    for item in cart.get("items", []):
        product = await get_product_by_id(item["product_id"])
        if not product or product.get("approval_status") != "approved":
            continue
        subtotal = product["price"] * item["qty"]
        total += subtotal
        items.append({
            "product_id": item["product_id"],
            "title": product.get("title"),
            "price": product.get("price"),
            "qty": item.get("qty"),
            "subtotal": round(subtotal, 2),
            "line_total": round(subtotal, 2),
            "product": {
                "id": product.get("id"),
                "title": product.get("title"),
                "price": product.get("price"),
                "image_url": product.get("image_url"),
                "seller_id": product.get("seller_id"),
            },
        })
    return {"items": items, "total": round(total, 2)}

async def debit_customer_wallets(user: dict, coins_used: float, wallet_used: float, refund_wallet_used: float, related_id: Optional[str] = None):
    db_user = await get_user_by_id(user["id"])
    if not db_user:
        raise HTTPException(status_code=404, detail="User not found")

    coins_used = round(max(0.0, float(coins_used)), 2)
    wallet_used = round(max(0.0, float(wallet_used)), 2)
    refund_wallet_used = round(max(0.0, float(refund_wallet_used)), 2)

    if coins_used > float(db_user.get("coins_balance", 0.0)):
        raise HTTPException(status_code=400, detail="Insufficient coins")
    if wallet_used > float(db_user.get("wallet_balance", 0.0)):
        raise HTTPException(status_code=400, detail="Insufficient wallet balance")
    if refund_wallet_used > float(db_user.get("refund_wallet_balance", 0.0)):
        raise HTTPException(status_code=400, detail="Insufficient refund wallet balance")

    if coins_used:
        await create_wallet_transaction(user["id"], -coins_used, "coins", "debit", "order_payment", related_id=related_id or "", meta={"source": "checkout"})
    if wallet_used:
        await create_wallet_transaction(user["id"], -wallet_used, "wallet", "debit", "order_payment", related_id=related_id or "", meta={"source": "checkout"})
    if refund_wallet_used:
        await create_wallet_transaction(user["id"], -refund_wallet_used, "refund", "debit", "order_payment", related_id=related_id or "", meta={"source": "checkout"})

    return coins_used + wallet_used + refund_wallet_used

async def create_order_from_cart(user: dict, address: str, phone: str, payment_method: str, order_id: Optional[str] = None, coins_used: float = 0.0, wallet_used: float = 0.0, refund_wallet_used: float = 0.0):
    cart = await get_or_create_cart(user["id"])
    summary = await calculate_cart(cart)
    if summary["total"] <= 0 or not summary["items"]:
        raise HTTPException(status_code=400, detail="Cart is empty")

    order_items = []
    seller_ids = set()
    total_amount = 0.0
    for item in cart.get("items", []):
        product = await get_product_by_id(item["product_id"])
        if not product or product.get("approval_status") != "approved":
            raise HTTPException(status_code=400, detail=f"Product {item['product_id']} unavailable")
        if item["qty"] > product.get("stock", 0):
            raise HTTPException(status_code=400, detail="Insufficient stock")
        subtotal = product["price"] * item["qty"]
        total_amount += subtotal
        seller_ids.add(product["seller_id"])
        order_items.append({
            "product_id": product["id"],
            "qty": item["qty"],
            "price": product["price"],
            "seller_id": product["seller_id"],
            "title": product["title"],
        })
        await db.products.update_one({"id": product["id"]}, {"$inc": {"stock": -item["qty"]}})

    order_total = round(total_amount, 2)
    coins_used = round(max(0.0, float(coins_used)), 2)
    wallet_used = round(max(0.0, float(wallet_used)), 2)
    refund_wallet_used = round(max(0.0, float(refund_wallet_used)), 2)
    payment_applied = coins_used + wallet_used + refund_wallet_used
    if payment_applied > order_total:
        raise HTTPException(status_code=400, detail="Payment amounts exceed order total")

    remaining_payment = round(order_total - payment_applied, 2)
    if payment_applied > 0:
        await debit_customer_wallets(user, coins_used, wallet_used, refund_wallet_used, related_id=order_id or "")

    order_id = order_id or f"order_{uuid.uuid4().hex[:12]}"
    order_doc = {
        "id": order_id,
        "user_id": user["id"],
        "items": order_items,
        "seller_ids": list(seller_ids),
        "total": order_total,
        "total_amount": order_total,
        "discount_amount": 0.0,
        "coupon_code": None,
        "address": address,
        "phone": phone,
        "payment_method": payment_method,
        "payment_status": "paid",
        "payment_txn": f"TXN-{uuid.uuid4().hex[:12].upper()}",
        "coins_used": coins_used,
        "wallet_used": wallet_used,
        "refund_wallet_used": refund_wallet_used,
        "payment_amount": remaining_payment,
        "status": "placed",
        "created_at": now_iso(),
    }
    await db.orders.insert_one(order_doc)
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": []}}, upsert=True)
    await create_user_notification(user["id"], "Order placed", f"Your order {order_id} has been placed.", "order", ref_id=order_id)
    return strip_mongo_id(order_doc)

async def get_address_by_id(address_id: str, user_id: str):
    address = await db.addresses.find_one({"id": address_id, "user_id": user_id}, {"_id": 0})
    return address

async def list_addresses_for_user(user_id: str):
    addresses = await db.addresses.find({"user_id": user_id}, {"_id": 0}).sort([("is_default", -1), ("created_at", -1)]).to_list(length=None)
    return addresses

async def unset_default_addresses(user_id: str):
    await db.addresses.update_many({"user_id": user_id, "is_default": True}, {"$set": {"is_default": False}})

async def create_address_for_user(user_id: str, data: AddressIn):
    if data.is_default:
        await unset_default_addresses(user_id)
    address = {
        "id": f"addr_{uuid.uuid4().hex[:12]}",
        "user_id": user_id,
        "label": data.label,
        "name": data.name,
        "phone": data.phone,
        "line1": data.line1,
        "line2": data.line2,
        "city": data.city,
        "state": data.state,
        "pincode": data.pincode,
        "is_default": data.is_default,
        "created_at": now_iso(),
    }
    await db.addresses.insert_one(address)
    address.pop("user_id", None)
    return address

async def update_address_for_user(address_id: str, user_id: str, data: AddressIn):
    address = await db.addresses.find_one({"id": address_id, "user_id": user_id})
    if not address:
        return None
    if data.is_default:
        await unset_default_addresses(user_id)
    updated = {
        "label": data.label,
        "name": data.name,
        "phone": data.phone,
        "line1": data.line1,
        "line2": data.line2,
        "city": data.city,
        "state": data.state,
        "pincode": data.pincode,
        "is_default": data.is_default,
    }
    await db.addresses.update_one({"id": address_id, "user_id": user_id}, {"$set": updated})
    address = await get_address_by_id(address_id, user_id)
    return address

async def delete_address_for_user(address_id: str, user_id: str):
    address = await db.addresses.find_one({"id": address_id, "user_id": user_id})
    if not address:
        return False
    result = await db.addresses.delete_one({"id": address_id, "user_id": user_id})
    if result.deleted_count == 0:
        return False
    if address.get("is_default"):
        next_addr = await db.addresses.find_one({"user_id": user_id}, {"_id": 0})
        if next_addr:
            await db.addresses.update_one({"id": next_addr["id"], "user_id": user_id}, {"$set": {"is_default": True}})
    return True

async def get_user_by_phone(phone: str):
    user = await db.users.find_one({"phone": phone})
    if user:
        user.pop("_id", None)
    return user

async def create_token_record(token: str, email: str, token_type: str, expiry_hours: int):
    await db.tokens.update_one(
        {"token": token, "type": token_type},
        {"$set": {"token": token, "email": email, "type": token_type, "expires_at": iso_after(hours=expiry_hours), "created_at": now_iso()}},
        upsert=True,
    )

async def find_token_record(token: str, token_type: str):
    rec = await db.tokens.find_one({"token": token, "type": token_type})
    if not rec or is_iso_expired(rec.get("expires_at")):
        return None
    return rec

async def delete_token_record(token: str, token_type: str):
    await db.tokens.delete_one({"token": token, "type": token_type})

async def ensure_indexes_and_tokens():
    await db.tokens.create_index("token", unique=True)
    await db.notifications.create_index([("user_id", 1), ("read", 1), ("created_at", -1)])

async def create_order_timeline(order_id: str, status: str, note: Optional[str] = None):
    return {"status": status, "at": now_iso(), "note": note or ""}

async def create_user_notification(user_id: str, title: str, body: str, ntype: str = "system", ref_id: Optional[str] = None):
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

async def ensure_seed_data():
    categories = [
        {"id": "cat-fashion", "name": "Fashion", "icon": "grid"},
        {"id": "cat-electronics", "name": "Electronics", "icon": "cpu"},
        {"id": "cat-home", "name": "Home", "icon": "home"},
        {"id": "cat-beauty", "name": "Beauty", "icon": "sparkles"},
        {"id": "cat-sports", "name": "Sports", "icon": "sports"},
    ]
    for category in categories:
        await db.categories.update_one(
            {"id": category["id"]},
            {"$setOnInsert": category},
            upsert=True,
        )

    admin = await get_user_by_email("admin@mewadamart.com")
    if not admin:
        await db.users.insert_one({
            "id": "admin_0001",
            "email": "admin@mewadamart.com",
            "password_hash": hash_password("Admin@123"),
            "name": "Platform Admin",
            "role": "admin",
            "email_verified": True,
            "is_active": True,
            "created_at": now_iso(),
        })

    seller = await get_user_by_email("seller@mewadamart.com")
    if not seller:
        await db.users.insert_one({
            "id": "seller_0001",
            "email": "seller@mewadamart.com",
            "password_hash": hash_password("Seller@123"),
            "name": "Trusted Seller",
            "role": "seller",
            "store_name": "Mewada Store",
            "aadhaar": "999988887777",
            "pan": "ZYXWV9876A",
            "kyc_status": "approved",
            "email_verified": True,
            "is_active": True,
            "coins_balance": 0.0,
            "wallet_balance": 0.0,
            "refund_wallet_balance": 0.0,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "created_at": now_iso(),
        })

    customer = await get_user_by_email("customer@mewadamart.com")
    if not customer:
        await db.users.insert_one({
            "id": "customer_0001",
            "email": "customer@mewadamart.com",
            "password_hash": hash_password("Customer@123"),
            "name": "Happy Customer",
            "role": "customer",
            "email_verified": True,
            "is_active": True,
            "coins_balance": 100.0,
            "wallet_balance": 0.0,
            "refund_wallet_balance": 0.0,
            "available_balance": 0.0,
            "pending_balance": 0.0,
            "created_at": now_iso(),
        })
        await create_wallet_transaction("customer_0001", 100.0, "coins", "credit", "welcome_bonus")

    seller = await get_user_by_email("seller@mewadamart.com")
    if seller and await db.products.count_documents({}) == 0:
        sample_products = [
            {
                "id": "prod-fashion-1",
                "seller_id": seller["id"],
                "title": "Handcrafted Ethnic Dress",
                "description": "Comfortable cotton dress for everyday wear.",
                "price": 1499.0,
                "category_id": "cat-fashion",
                "image_url": "https://example.com/kurta.jpg",
                "stock": 20,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
            {
                "id": "prod-electronics-1",
                "seller_id": seller["id"],
                "title": "Wireless Earbuds",
                "description": "Noise-cancelling earbuds with long battery life.",
                "price": 2499.0,
                "category_id": "cat-electronics",
                "image_url": "https://example.com/earbuds.jpg",
                "stock": 35,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
            {
                "id": "prod-home-1",
                "seller_id": seller["id"],
                "title": "Ceramic Dinner Set",
                "description": "Elegant 16-piece dinner set for family meals.",
                "price": 2199.0,
                "category_id": "cat-home",
                "image_url": "https://example.com/dinner-set.jpg",
                "stock": 18,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
            {
                "id": "prod-beauty-1",
                "seller_id": seller["id"],
                "title": "Natural Skin Serum",
                "description": "Lightweight serum for glowing skin.",
                "price": 499.0,
                "category_id": "cat-beauty",
                "image_url": "https://example.com/serum.jpg",
                "stock": 45,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
            {
                "id": "prod-sports-1",
                "seller_id": seller["id"],
                "title": "Fitness Tracker",
                "description": "Track your workouts and sleep with ease.",
                "price": 1699.0,
                "category_id": "cat-sports",
                "image_url": "https://example.com/tracker.jpg",
                "stock": 28,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
            {
                "id": "prod-fashion-2",
                "seller_id": seller["id"],
                "title": "Denim Jacket",
                "description": "A classic denim jacket for a polished casual look.",
                "price": 1999.0,
                "category_id": "cat-fashion",
                "image_url": "https://example.com/jacket.jpg",
                "stock": 14,
                "approval_status": "approved",
                "created_at": now_iso(),
            },
        ]
        await db.products.insert_many(sample_products)

    # Init coupon and banner collections with sample admin content if empty
    if await db.coupons.count_documents({}) == 0:
        await db.coupons.insert_one({
            "code": "WELCOME10",
            "discount_type": "percentage",
            "discount_value": 10.0,
            "expires_at": (datetime.now(timezone.utc) + timedelta(days=30)).isoformat(),
            "active": True,
            "usage_limit": 100,
        })

    if await db.banners.count_documents({}) == 0:
        await db.banners.insert_many([
            {
                "id": "banner_welcome",
                "title": "Summer Sale is Live",
                "subtitle": "Up to 20% off on select categories",
                "image_url": "https://example.com/sale-banner.jpg",
                "target_url": "/sale",
                "active": True,
                "priority": 100,
            },
        ])

async def create_payouts_for_order(order):
    existing = await db.payouts.count_documents({"order_id": order["id"]})
    if existing > 0:
        return
    commission_rate = await get_commission_rate()
    seller_totals = {}
    for item in order.get("items", []):
        seller_totals.setdefault(item["seller_id"], 0.0)
        seller_totals[item["seller_id"]] += item["price"] * item["qty"]
    for seller_id, subtotal in seller_totals.items():
        payout_amount = round(subtotal * (100.0 - commission_rate) / 100.0, 2)
        await db.payouts.insert_one({
            "id": f"payout_{uuid.uuid4().hex[:12]}",
            "order_id": order["id"],
            "seller_id": seller_id,
            "amount": payout_amount,
            "commission_rate": commission_rate,
            "status": "pending",
            "created_at": now_iso(),
        })
        await db.users.update_one({"id": seller_id}, {"$inc": {"pending_balance": payout_amount}})
        await create_wallet_transaction(seller_id, payout_amount, "pending", "credit", "seller_payout_pending", related_id=order["id"], meta={"commission_rate": commission_rate})

async def ensure_indexes_and_seed():
    await audit_logger.ensure_indexes()
    await backup_manager.ensure_indexes()
    await ensure_seed_data()

@app.get("/")
async def root_api():
    return {"app": "Mewada Mart"}

@api.get("/")
async def api_root():
    return {"app": "Mewada Mart"}

@api.post("/auth/login")
async def login(data: LoginIn):
    user = await get_user_by_email(data.email)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.get("lock_until") and not is_iso_expired(user["lock_until"]):
        raise HTTPException(status_code=423, detail="Account locked due to multiple failed logins")
    if not verify_password(data.password, user.get("password_hash", "")):
        await db.users.update_one({"id": user["id"]}, {"$inc": {"login_attempts": 1}})
        user = await db.users.find_one({"id": user["id"]})
        if user.get("login_attempts", 0) >= MAX_LOGIN_ATTEMPTS:
            await db.users.update_one({"id": user["id"]}, {"$set": {"lock_until": iso_after(minutes=LOCK_MINUTES)}})
            raise HTTPException(status_code=423, detail="Account locked due to multiple failed logins")
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if not user.get("is_active", True):
        raise HTTPException(status_code=403, detail="Account inactive")
    await db.users.update_one({"id": user["id"]}, {"$set": {"login_attempts": 0, "lock_until": None}})
    token = create_token(user["id"], user["role"])
    return {"access_token": token, "token_type": "bearer", "user": user_to_out(user)}

@api.post("/auth/register")
async def register(data: RegisterIn):
    email = normalize_email(data.email)
    existing = await get_user_by_email(email)
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    if data.role == "seller":
        if not data.store_name or not data.aadhaar or not data.pan:
            raise HTTPException(status_code=400, detail="Seller registration requires store_name, aadhaar, and pan")
        if not AADHAAR_RE.match(data.aadhaar):
            raise HTTPException(status_code=400, detail="Aadhaar must be 12 digits")
        if not PAN_RE.match(data.pan):
            raise HTTPException(status_code=400, detail="PAN format invalid")
        kyc_status = "pending"
        coins_balance = 0.0
    else:
        kyc_status = None
        coins_balance = 100.0
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    user_doc = {
        "id": user_id,
        "email": email,
        "password_hash": hash_password(data.password),
        "name": data.name,
        "role": data.role,
        "store_name": data.store_name,
        "aadhaar": data.aadhaar,
        "pan": data.pan,
        "kyc_status": kyc_status,
        "email_verified": False,
        "is_active": True,
        "coins_balance": coins_balance,
        "wallet_balance": 0.0,
        "refund_wallet_balance": 0.0,
        "available_balance": 0.0,
        "pending_balance": 0.0,
        "created_at": now_iso(),
    }
    await db.users.insert_one(user_doc)
    if data.role == 'customer' and coins_balance > 0:
        await create_wallet_transaction(user_id, coins_balance, 'coins', 'credit', 'welcome_bonus')
    token = create_token(user_id, data.role)
    return {"access_token": token, "token_type": "bearer", "user": user_to_out(user_doc)}

@api.post("/auth/verify-email/resend")
async def resend_verify_email(data: ForgotPasswordIn):
    user = await get_user_by_email(data.email)
    if not user:
        return {"ok": True}
    if user.get("email_verified"):
        return {"ok": True}
    token = gen_url_token()
    await create_token_record(token, user["email"], "email_verify", EMAIL_TOKEN_TTL_HOURS)
    link = f"{FRONTEND_URL}/(auth)/verify-email?token={token}" if FRONTEND_URL else f"/(auth)/verify-email?token={token}"
    await send_email(user["email"], "Verify your email", "Please verify your email.", link=link)
    return {"ok": True}

@api.post("/auth/verify-email")
async def verify_email(token: str = Body(..., embed=True)):
    rec = await find_token_record(token, "email_verify")
    if not rec:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    await db.users.update_one({"email": normalize_email(rec["email"])}, {"$set": {"email_verified": True}})
    await delete_token_record(token, "email_verify")
    return {"ok": True}

@api.post("/auth/forgot-password")
async def forgot_password(data: ForgotPasswordIn):
    user = await get_user_by_email(data.email)
    if not user:
        return {"ok": True}
    token = gen_url_token()
    await create_token_record(token, user["email"], "reset_password", RESET_TOKEN_TTL_HOURS)
    if FRONTEND_URL:
        link = f"{FRONTEND_URL}/(auth)/reset-password?token={token}"
    else:
        link = f"/reset-password?token={token}"
    await send_email(user["email"], "Reset your password", "Use the link to reset your password.", link=link)
    return {"ok": True}

@api.post("/auth/reset-password")
async def reset_password(token: str = Body(...), new_password: str = Body(..., embed=True, min_length=6)):
    rec = await find_token_record(token, "reset_password")
    if not rec:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    await db.users.update_one({"email": normalize_email(rec["email"])}, {"$set": {"password_hash": hash_password(new_password)}})
    await delete_token_record(token, "reset_password")
    return {"ok": True}

@api.post("/auth/otp/send")
async def otp_send(data: OTPSendIn):
    import random
    code = ''.join([str(random.randint(0, 9)) for _ in range(6)])
    expires_at = iso_after(minutes=10)
    await db.otps.update_one({"phone": data.phone}, {"$set": {"phone": data.phone, "code": code, "expires_at": expires_at, "created_at": now_iso()}}, upsert=True)
    await send_email(f"otp+{data.phone}@mewada.io", "Your OTP code", f"Your OTP is {code}")
    return {"ok": True}

@api.post("/auth/otp/verify")
async def otp_verify(data: OTPVerifyIn):
    rec = await db.otps.find_one({"phone": data.phone})
    if not rec or rec.get("code") != data.code or is_iso_expired(rec.get("expires_at")):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP")
    user = await get_user_by_phone(data.phone)
    if not user:
        email = f"otp_{data.phone}@mewada.io"
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        user_doc = {
            "id": user_id,
            "email": email,
            "password_hash": hash_password(data.code),
            "name": data.name or f"User {data.phone[-4:]}",
            "role": "customer",
            "phone": data.phone,
            "email_verified": True,
            "is_active": True,
            "created_at": now_iso(),
        }
        await db.users.insert_one(user_doc)
        user = user_doc
    token = create_token(user["id"], user["role"])
    return {"access_token": token, "token_type": "bearer", "user": user_to_out(user)}

@api.get("/auth/me")
async def me(user=Depends(get_current_user)):
    return user_to_out(user)

@api.post("/auth/logout")
async def logout(user=Depends(get_current_user)):
    return {"ok": True}

@api.patch("/auth/me")
async def update_me(data: UserUpdateIn, user=Depends(get_current_user)):
    update = {k: v for k, v in data.model_dump().items() if v is not None}
    if not update:
        raise HTTPException(status_code=400, detail="No update data provided")
    if "phone" in update:
        existing = await db.users.find_one({"phone": update["phone"], "id": {"$ne": user["id"]}})
        if existing:
            raise HTTPException(status_code=400, detail="Phone already in use")
    if "aadhaar" in update and update["aadhaar"] and not AADHAAR_RE.match(update["aadhaar"]):
        raise HTTPException(status_code=400, detail="Aadhaar must be 12 digits")
    if "pan" in update and update["pan"] and not PAN_RE.match(update["pan"]):
        raise HTTPException(status_code=400, detail="PAN format invalid")
    await db.users.update_one({"id": user["id"]}, {"$set": update})
    updated = await get_user_by_id(user["id"])
    return user_to_out(updated)

@api.get("/categories")
async def list_categories():
    categories = await db.categories.find({}, {"_id": 0}).to_list(length=None)
    return categories

@api.post("/admin/categories")
async def admin_create_category(data: CategoryIn, admin=Depends(require_roles("admin"))):
    existing = await db.categories.find_one({"name": data.name.strip()})
    if existing:
        raise HTTPException(status_code=400, detail="Category already exists")
    category_id = f"cat_{uuid.uuid4().hex[:12]}"
    category_doc = {
        "id": category_id,
        "name": data.name.strip(),
        "icon": data.icon or "grid",
        "image_url": data.image_url,
        "created_at": now_iso(),
    }
    await db.categories.insert_one(category_doc)
    return strip_mongo_id(category_doc)

@api.put("/admin/categories/{category_id}")
async def admin_update_category(category_id: str, data: CategoryIn, admin=Depends(require_roles("admin"))):
    update = {
        "name": data.name.strip(),
        "icon": data.icon or "grid",
        "image_url": data.image_url,
        "updated_at": now_iso(),
    }
    result = await db.categories.update_one({"id": category_id}, {"$set": update})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    category = await db.categories.find_one({"id": category_id}, {"_id": 0})
    return strip_mongo_id(category)

@api.delete("/admin/categories/{category_id}")
async def admin_delete_category(category_id: str, admin=Depends(require_roles("admin"))):
    linked = await db.products.count_documents({"category_id": category_id})
    if linked > 0:
        raise HTTPException(status_code=400, detail="Cannot delete category in use by products")
    result = await db.categories.delete_one({"id": category_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Category not found")
    return {"ok": True}

@api.get("/admin/products")
async def admin_list_products(status_filter: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {}
    if status_filter in ("pending", "approved", "rejected"):
        query["approval_status"] = status_filter
    products = await db.products.find(query, {"_id": 0}).to_list(length=None)
    results = []
    for product in products:
        seller = await db.users.find_one({"id": product.get("seller_id")}, {"_id": 0})
        if seller:
            product["seller_name"] = seller.get("name")
        results.append(product)
    return results

@api.post("/admin/products/{product_id}/approval")
async def admin_approve_product(product_id: str, data: KYCDecisionIn, admin=Depends(require_roles("admin"))):
    status = "approved" if data.approve else "rejected"
    update = {
        "approval_status": status,
        "approval_note": data.note or "",
        "approval_at": now_iso(),
    }
    result = await db.products.update_one({"id": product_id}, {"$set": update})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    return product

@api.get("/admin/orders")
async def admin_list_orders(status: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {}
    if status:
        query["status"] = status
    orders = await db.orders.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    results = []
    for order in orders:
        user = await db.users.find_one({"id": order.get("user_id")}, {"_id": 0, "name": 1})
        order["user_name"] = user.get("name") if user else "Customer"
        order["total"] = order.get("total_amount", 0)
        results.append(order)
    return results

@api.get("/admin/users")
async def admin_list_users(role: Optional[str] = None, q: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {}
    if role and role != "all":
        query["role"] = role
    if q:
        regex = re.compile(re.escape(q), re.IGNORECASE)
        query["$or"] = [{"name": regex}, {"email": regex}, {"store_name": regex}]
    users = await db.users.find(query, {"_id": 0, "password_hash": 0}).to_list(length=None)
    return users

@api.post("/admin/users/{user_id}/toggle-active")
async def admin_toggle_user_active(user_id: str, admin=Depends(require_roles("admin"))):
    user = await db.users.find_one({"id": user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if user.get("role") == "admin":
        raise HTTPException(status_code=403, detail="Cannot toggle admin user")
    is_active = not bool(user.get("is_active", True))
    await db.users.update_one({"id": user_id}, {"$set": {"is_active": is_active}})
    updated = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    return updated

@api.get("/admin/notifications/history")
async def admin_notifications_history(admin=Depends(require_roles("admin"))):
    notifications = await db.notifications.find({}, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    return notifications

@api.get("/admin/settings")
async def admin_get_settings(admin=Depends(require_roles("admin"))):
    settings = await list_all_settings()
    settings["commission_rate"] = await get_commission_rate()
    settings.setdefault("currency_symbol", "₹")
    settings.setdefault("support_email", "support@mewadamart.com")
    settings.setdefault("ai_enabled", False)
    return settings

@api.get("/admin/finance/summary")
async def admin_finance_summary(admin=Depends(require_roles("admin"))):
    revenue_cursor = db.orders.aggregate([
        {"$match": {"status": {"$in": ["placed", "shipped", "delivered"]}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ])
    revenue_result = await revenue_cursor.to_list(length=1)
    total_revenue = revenue_result[0]["total"] if revenue_result else 0.0
    payouts_pending = await db.payouts.count_documents({"status": "pending"})
    refunds_pending = await db.returns.count_documents({"status": {"$in": ["approved", "picked_up"]}})
    coins_cursor = db.users.aggregate([
        {"$group": {"_id": None, "coins_total": {"$sum": {"$ifNull": ["$coins_balance", 0]}}}}
    ])
    coins_result = await coins_cursor.to_list(length=1)
    coins_total = coins_result[0]["coins_total"] if coins_result else 0
    return {
        "total_revenue": round(float(total_revenue), 2),
        "payouts_pending": payouts_pending,
        "refunds_pending": refunds_pending,
        "coins_total": round(float(coins_total), 2),
    }

@api.get("/admin/fraud/summary")
async def admin_fraud_summary(admin=Depends(require_roles("admin"))):
    suspicious_orders_count = await db.returns.count_documents({"status": "requested"})
    aggregate = db.returns.aggregate([
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}},
        {"$match": {"count": {"$gt": 2}}}
    ])
    user_ids = [doc["_id"] for doc in await aggregate.to_list(length=None)]
    users = []
    if user_ids:
        users = await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "name": 1, "email": 1, "id": 1}).to_list(length=None)
    return {"suspicious_orders_count": suspicious_orders_count, "users_with_many_returns": users}

@api.get("/admin/reports")
async def admin_reports(admin=Depends(require_roles("admin"))):
    orders = await db.orders.find({"status": {"$in": ["placed", "shipped", "delivered"]}}, {"_id": 0}).to_list(length=None)
    total_revenue = sum(o.get("total_amount", 0) for o in orders)
    orders_count = len(orders)
    avg_order_value = round(total_revenue / orders_count, 2) if orders_count else 0.0
    status_breakdown = {}
    revenue_by_day = {}
    for o in orders:
        status = o.get("status", "unknown")
        status_breakdown[status] = status_breakdown.get(status, 0) + 1
        try:
            date_key = datetime.fromisoformat(o.get("created_at", now_iso())).date().isoformat()
        except Exception:
            date_key = datetime.now(timezone.utc).date().isoformat()
        revenue_by_day[date_key] = revenue_by_day.get(date_key, 0) + float(o.get("total_amount", 0))
    last_30 = []
    today = datetime.now(timezone.utc).date()
    for i in range(29, -1, -1):
        day = today - timedelta(days=i)
        last_30.append({"date": day.isoformat(), "revenue": round(revenue_by_day.get(day.isoformat(), 0.0), 2)})
    seller_stats = {}
    product_stats = {}
    for o in orders:
        for item in o.get("items", []):
            seller_id = item.get("seller_id")
            product_id = item.get("product_id")
            revenue = float(item.get("price", 0)) * int(item.get("qty", 0))
            seller_stats.setdefault(seller_id, {"revenue": 0.0, "units": 0}).update({
                "revenue": seller_stats.get(seller_id, {"revenue": 0.0}).get("revenue", 0.0) + revenue,
                "units": seller_stats.get(seller_id, {"units": 0}).get("units", 0) + int(item.get("qty", 0)),
            })
            if product_id:
                if product_id not in product_stats:
                    product_stats[product_id] = {"product_title": item.get("title"), "revenue": 0.0, "units": 0}
                product_stats[product_id]["revenue"] += revenue
                product_stats[product_id]["units"] += int(item.get("qty", 0))
    top_sellers = sorted(
        [
            {"seller_id": sid, "revenue": round(stats["revenue"], 2), "units": stats["units"]}
            for sid, stats in seller_stats.items()
        ], key=lambda x: x["revenue"], reverse=True
    )[:5]
    if top_sellers:
        seller_names = {u["id"]: u["name"] for u in await db.users.find({"id": {"$in": [s["seller_id"] for s in top_sellers]}}, {"_id": 0, "id": 1, "name": 1}).to_list(length=None)}
        for seller in top_sellers:
            seller["seller_name"] = seller_names.get(seller["seller_id"], "Seller")
    top_products = sorted(
        [
            {"product_id": pid, "product_title": stats["product_title"], "revenue": round(stats["revenue"], 2), "units": stats["units"]}
            for pid, stats in product_stats.items()
        ], key=lambda x: x["revenue"], reverse=True
    )[:5]
    return {
        "total_revenue": round(total_revenue, 2),
        "orders_count": orders_count,
        "avg_order_value": round(avg_order_value, 2),
        "status_breakdown": status_breakdown,
        "revenue_by_day": last_30,
        "top_sellers": top_sellers,
        "top_products": top_products,
    }

@api.get("/admin/bi")
async def admin_bi(admin=Depends(require_roles("admin"))):
    orders = await db.orders.find({"status": {"$in": ["placed", "shipped", "delivered"]}}, {"_id": 0}).to_list(length=None)
    category_revenue = {}
    product_ids = {item.get("product_id") for order in orders for item in order.get("items", []) if item.get("product_id")}
    products = {}
    if product_ids:
        for p in await db.products.find({"id": {"$in": list(product_ids)}}, {"_id": 0}).to_list(length=None):
            products[p["id"]] = p
    for order in orders:
        for item in order.get("items", []):
            pid = item.get("product_id")
            product = products.get(pid)
            category_id = product.get("category_id") if product else None
            if not category_id:
                continue
            amount = float(item.get("price", 0)) * int(item.get("qty", 0))
            category_revenue[category_id] = category_revenue.get(category_id, 0) + amount
    top_categories = sorted(
        [{"category_id": cid, "revenue": round(value, 2)} for cid, value in category_revenue.items()],
        key=lambda x: x["revenue"], reverse=True
    )[:5]
    total_returns = await db.returns.count_documents({})
    refund_cursor = db.returns.aggregate([
        {"$match": {"status": "refunded"}},
        {"$group": {"_id": None, "total_refund": {"$sum": "$refund_amount"}}}
    ])
    refund_result = await refund_cursor.to_list(length=1)
    total_refund_amount = refund_result[0]["total_refund"] if refund_result else 0.0
    return {
        "top_categories": top_categories,
        "total_returns": total_returns,
        "total_refund_amount": round(float(total_refund_amount), 2),
    }

@api.get("/admin/ai/config")
async def admin_ai_config(admin=Depends(require_roles("admin"))):
    cfg = await get_setting("ai_config", {
        "enabled": False,
        "model": "gpt-4.1",
        "endpoint": "https://api.example.com/ai",
    })
    return cfg

@api.get("/admin/commission/overrides")
async def admin_commission_overrides(admin=Depends(require_roles("admin"))):
    overrides = await db.commission_overrides.find({}, {"_id": 0}).to_list(length=None)
    return overrides

@api.get("/admin/roles")
async def admin_roles(admin=Depends(require_roles("admin"))):
    roles = [
        {"key": "superadmin", "permissions": ["manage_all", "view_reports", "manage_users", "manage_products", "access_finance"]},
        {"key": "finance", "permissions": ["view_reports", "manage_payouts", "view_finance"]},
        {"key": "operations", "permissions": ["manage_orders", "manage_returns", "view_notifications"]},
        {"key": "support", "permissions": ["view_users", "view_notifications", "manage_feedback"]},
    ]
    return roles

@api.post("/admin/backup/export")
async def admin_backup_export(admin=Depends(require_roles("admin"))):
    backup = await backup_manager.create_backup(
        admin_id=admin["id"],
        backup_name=f"Export {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S')}",
        description="Exported backup via admin export endpoint",
    )
    data = await backup_manager.export_backup(backup["id"])
    if not data:
        raise HTTPException(status_code=500, detail="Backup export failed")
    return {"backup": backup, "data": __import__("json").loads(data.decode("utf-8"))}

@api.get("/admin/coupons")
async def admin_list_coupons(admin=Depends(require_roles("admin"))):
    coupons = await db.coupons.find({}, {"_id": 0}).to_list(length=None)
    return coupons

@api.post("/admin/coupons")
async def admin_create_coupon(data: CouponIn, admin=Depends(require_roles("admin"))):
    code = data.code.strip().upper()
    if await db.coupons.find_one({"code": code}):
        raise HTTPException(status_code=400, detail="Coupon code already exists")
    coupon_doc = data.model_dump()
    coupon_doc["code"] = code
    await db.coupons.insert_one(coupon_doc)
    return strip_mongo_id(coupon_doc)

@api.put("/admin/coupons/{coupon_code}")
async def admin_update_coupon(coupon_code: str, data: CouponIn, admin=Depends(require_roles("admin"))):
    new_code = data.code.strip().upper()
    if new_code != coupon_code.upper() and await db.coupons.find_one({"code": new_code}):
        raise HTTPException(status_code=400, detail="Coupon code already exists")
    update = data.model_dump()
    update["code"] = new_code
    result = await db.coupons.update_one({"code": coupon_code.upper()}, {"$set": update})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Coupon not found")
    coupon = await db.coupons.find_one({"code": new_code}, {"_id": 0})
    return coupon

@api.delete("/admin/coupons/{coupon_code}")
async def admin_delete_coupon(coupon_code: str, admin=Depends(require_roles("admin"))):
    result = await db.coupons.delete_one({"code": coupon_code.upper()})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Coupon not found")
    return {"deleted": True}

@api.get("/admin/banners")
async def admin_list_banners(admin=Depends(require_roles("admin"))):
    banners = await db.banners.find({}, {"_id": 0}).sort("priority", -1).to_list(length=None)
    return banners

@api.post("/admin/banners")
async def admin_create_banner(data: BannerIn, admin=Depends(require_roles("admin"))):
    banner_doc = data.model_dump()
    banner_doc["id"] = f"banner_{uuid.uuid4().hex[:12]}"
    await db.banners.insert_one(banner_doc)
    return strip_mongo_id(banner_doc)

@api.put("/admin/banners/{banner_id}")
async def admin_update_banner(banner_id: str, data: BannerIn, admin=Depends(require_roles("admin"))):
    result = await db.banners.update_one({"id": banner_id}, {"$set": data.model_dump()})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Banner not found")
    banner = await db.banners.find_one({"id": banner_id}, {"_id": 0})
    return banner

@api.delete("/admin/banners/{banner_id}")
async def admin_delete_banner(banner_id: str, admin=Depends(require_roles("admin"))):
    result = await db.banners.delete_one({"id": banner_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Banner not found")
    return {"deleted": True}

@api.get("/admin/wallets")
async def admin_list_wallets(admin=Depends(require_roles("admin"))):
    wallets = await db.users.find({"role": {"$in": ["customer", "seller"]}}, {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "coins_balance": 1, "wallet_balance": 1, "refund_wallet_balance": 1, "available_balance": 1, "pending_balance": 1}).to_list(length=None)
    for wallet in wallets:
        wallet["coins_balance"] = wallet.get("coins_balance", 0)
        wallet["wallet_balance"] = wallet.get("wallet_balance", 0)
        wallet["refund_wallet_balance"] = wallet.get("refund_wallet_balance", 0)
        wallet["available_balance"] = wallet.get("available_balance", 0)
        wallet["pending_balance"] = wallet.get("pending_balance", 0)
    return wallets

@api.get("/admin/wallets/transactions")
async def admin_wallet_transactions(user_id: Optional[str] = None, currency: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {}
    if user_id:
        query["user_id"] = user_id
    if currency:
        query["currency"] = currency
    txns = await db.wallet_transactions.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    return txns

@api.post("/admin/wallets/adjust")
async def admin_adjust_wallet(data: WalletAdjustmentIn, admin=Depends(require_roles("admin"))):
    user = await db.users.find_one({"id": data.user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    if data.currency not in {"coins", "wallet", "refund"}:
        raise HTTPException(status_code=400, detail="Invalid currency type")
    field_map = {"coins": "coins_balance", "wallet": "wallet_balance", "refund": "refund_wallet_balance"}
    field = field_map[data.currency]
    balance = float(user.get(field, 0.0)) + float(data.amount)
    if balance < 0:
        raise HTTPException(status_code=400, detail="Adjustment would result in negative balance")
    await db.users.update_one({"id": data.user_id}, {"$set": {field: balance}})
    await create_wallet_transaction(data.user_id, data.amount, data.currency, "admin_adjustment", data.reason, related_id=None, meta={"admin_id": admin["id"]})
    await db.notifications.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": data.user_id,
        "title": "Wallet update",
        "body": f"{data.reason}. {data.currency.capitalize()} balance changed by {data.amount}.",
        "type": "wallet",
        "created_at": now_iso(),
        "read": False,
    })
    return {"user_id": data.user_id, field: balance}

@api.get("/products")
async def list_products(
    seller_id: Optional[str] = None,
    category_id: Optional[str] = None,
    auth: Optional[HTTPAuthorizationCredentials] = Depends(bearer),
):
    query = {}
    user = None
    if auth and auth.credentials:
        payload = decode_token(auth.credentials)
        if payload:
            user = await db.users.find_one({"id": payload.get("user_id")}, {"_id": 0})
    if seller_id:
        query["seller_id"] = seller_id
        if not user or user.get("role") != "seller" or user.get("id") != seller_id:
            query["approval_status"] = "approved"
    else:
        query["approval_status"] = "approved"
    if category_id:
        query["category_id"] = category_id
    if not (seller_id and user and user.get("role") == "seller" and user.get("id") == seller_id):
        query["stock"] = {"$gt": 0}
    cursor = db.products.find(query, {"_id": 0})
    products = await cursor.sort("stock", -1).to_list(length=None)
    enriched = []
    for product in products:
        enriched.append(await enrich_product(product))
    return enriched

@api.get("/products/search/advanced")
async def search_products(
    q: Optional[str] = None,
    min_price: Optional[float] = None,
    max_price: Optional[float] = None,
    sort_by: Optional[str] = None,
    category_id: Optional[str] = None,
    seller_id: Optional[str] = None,
):
    query = {"approval_status": "approved", "stock": {"$gt": 0}}
    if q:
        regex = re.compile(re.escape(q), re.IGNORECASE)
        query["$or"] = [{"title": regex}, {"description": regex}]
    if min_price is not None:
        query["price"] = {**query.get("price", {}), "$gte": min_price}
    if max_price is not None:
        query["price"] = {**query.get("price", {}), "$lte": max_price}
    if category_id:
        query["category_id"] = category_id
    if seller_id:
        query["seller_id"] = seller_id
    cursor = db.products.find(query, {"_id": 0})
    products = await cursor.to_list(length=None)
    enriched = []
    for product in products:
        enriched.append(await enrich_product(product))
    if sort_by == "price_asc":
        enriched.sort(key=lambda x: x.get("price", 0))
    elif sort_by == "price_desc":
        enriched.sort(key=lambda x: x.get("price", 0), reverse=True)
    elif sort_by == "newest":
        enriched.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return enriched

@api.get("/products/{product_id}")
async def get_product(product_id: str):
    product = await get_product_by_id(product_id)
    if not product or product.get("approval_status") != "approved":
        raise HTTPException(status_code=404, detail="Product not found")
    return await enrich_product(product)

@api.get("/cart")
async def get_cart(user=Depends(get_current_user)):
    cart = await get_or_create_cart(user["id"])
    return await calculate_cart(cart)

@api.post("/cart/add")
async def add_to_cart(item: CartItemIn, user=Depends(get_current_user)):
    product = await get_product_by_id(item.product_id)
    if not product or product.get("approval_status") != "approved":
        raise HTTPException(status_code=404, detail="Product not found")
    if item.qty < 1:
        raise HTTPException(status_code=400, detail="Quantity must be at least 1")
    if item.qty > product.get("stock", 0):
        raise HTTPException(status_code=400, detail="Insufficient stock")
    cart = await get_or_create_cart(user["id"])
    items = cart.get("items", [])
    found = False
    for row in items:
        if row["product_id"] == item.product_id:
            row["qty"] += item.qty
            found = True
            break
    if not found:
        items.append({"product_id": item.product_id, "qty": item.qty})
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": items}}, upsert=True)
    return await calculate_cart({"items": items})

@api.post("/cart/remove")
async def remove_from_cart(item: CartItemIn, user=Depends(get_current_user)):
    cart = await get_or_create_cart(user["id"])
    items = cart.get("items", [])
    new_items = []
    for row in items:
        if row["product_id"] == item.product_id:
            remaining = row["qty"] - item.qty
            if remaining > 0:
                new_items.append({"product_id": row["product_id"], "qty": remaining})
        else:
            new_items.append(row)
    await db.carts.update_one({"user_id": user["id"]}, {"$set": {"items": new_items}}, upsert=True)
    return await calculate_cart({"items": new_items})

@api.get("/addresses")
async def list_addresses(user=Depends(get_current_user)):
    addresses = await list_addresses_for_user(user["id"])
    return addresses

@api.post("/addresses")
async def create_address(data: AddressIn, cred: HTTPAuthorizationCredentials = Depends(bearer)):
    if not cred or not cred.credentials:
        raise HTTPException(status_code=401, detail="Missing token")
    payload = decode_token(cred.credentials)
    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")
    user = await db.users.find_one({"id": payload.get("user_id")}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    # debug logging to help diagnose serialization issues
    try:
        with open('/tmp/address_debug.log', 'a') as f:
            f.write(now_iso() + ' - create_address called\n')
            f.write(f'user id: {user.get("id")}, data: {data.model_dump()}\n')
    except Exception:
        pass
    # proceed to create address
    address = await create_address_for_user(user["id"], data)
    # Ensure only JSON-serializable primitive fields are returned
    allowed = ["id", "label", "name", "phone", "line1", "line2", "city", "state", "pincode", "is_default", "created_at"]
    resp = {k: address.get(k) for k in allowed if k in address}
    return resp

@api.put("/addresses/{address_id}")
async def update_address(address_id: str, data: AddressIn, user=Depends(get_current_user)):
    address = await update_address_for_user(address_id, user["id"], data)
    if not address:
        raise HTTPException(status_code=404, detail="Address not found")
    address.pop("_id", None)
    return address

@api.delete("/addresses/{address_id}")
async def delete_address(address_id: str, user=Depends(get_current_user)):
    deleted = await delete_address_for_user(address_id, user["id"])
    if not deleted:
        raise HTTPException(status_code=404, detail="Address not found")
    return {"ok": True}

@api.post("/checkout")
async def checkout(data: CheckoutIn, user=Depends(get_current_user)):
    cart = await get_or_create_cart(user["id"])
    summary = await calculate_cart(cart)
    if summary["total"] <= 0 or not summary["items"]:
        raise HTTPException(status_code=400, detail="Cart is empty")

    coupon = None
    discount_amount = 0.0
    if data.coupon_code:
        coupon = await validate_coupon(data.coupon_code)
        if not coupon:
            raise HTTPException(status_code=400, detail="Invalid or expired coupon")
        summary["total"], discount_amount = await apply_coupon(summary["total"], coupon)

    order_id = f"order_{uuid.uuid4().hex[:12]}"
    order = await create_order_from_cart(
        user,
        data.address,
        data.phone,
        data.payment_method,
        order_id=order_id,
        coins_used=data.coins_used,
        wallet_used=data.wallet_used,
        refund_wallet_used=data.refund_wallet_used,
    )
    if coupon:
        await adjust_coupon_usage(coupon["code"], -1)
    return order

@api.post("/payments/razorpay/order")
async def create_razorpay_order(data: RazorpayCreateIn, user=Depends(get_current_user)):
    if not data.address.strip() or not data.phone.strip():
        raise HTTPException(status_code=400, detail="Address and phone are required")
    if not re.fullmatch(r"\d{10,15}", data.phone.strip()):
        raise HTTPException(status_code=400, detail="Invalid phone number")
    order_id = f"order_{uuid.uuid4().hex[:12]}"
    razorpay_order_id = f"rzp_order_{uuid.uuid4().hex[:10]}"
    await db.razorpay_orders.insert_one({
        "order_id": order_id,
        "razorpay_order_id": razorpay_order_id,
        "user_id": user["id"],
        "address": data.address,
        "phone": data.phone,
        "coins_used": data.coins_used,
        "wallet_used": data.wallet_used,
        "refund_wallet_used": data.refund_wallet_used,
        "created_at": now_iso(),
        "status": "created",
    })
    gateway_available = bool(os.environ.get('RAZORPAY_SECRET') and os.environ.get('RAZORPAY_KEY'))
    return {"order_id": order_id, "razorpay_order_id": razorpay_order_id, "gateway_available": gateway_available}

@api.post("/payments/razorpay/verify")
async def verify_razorpay_payment(data: RazorpayVerifyIn, user=Depends(get_current_user)):
    record = await db.razorpay_orders.find_one({"razorpay_order_id": data.razorpay_order_id, "user_id": user["id"]})
    if not record:
        raise HTTPException(status_code=404, detail="Payment order not found")
    if record.get("status") != "created":
        raise HTTPException(status_code=400, detail="Payment already verified or invalid")
    # Reject obvious mock signatures/payments
    if isinstance(data.razorpay_signature, str) and data.razorpay_signature.startswith("mock_sig_"):
        raise HTTPException(status_code=400, detail="Mock payment signatures are not accepted")

    if not data.razorpay_payment_id.startswith("pay_"):
        raise HTTPException(status_code=400, detail="Invalid payment details")

    # Require real Razorpay secret for signature verification
    RAZORPAY_SECRET = os.environ.get('RAZORPAY_SECRET')
    if not RAZORPAY_SECRET:
        raise HTTPException(status_code=503, detail="Payment gateway not configured on server")

    # Verify HMAC-SHA256 signature: hexdigest of order_id|payment_id using secret
    try:
        expected = hmac.new(RAZORPAY_SECRET.encode('utf-8'), f"{data.razorpay_order_id}|{data.razorpay_payment_id}".encode('utf-8'), hashlib.sha256).hexdigest()
    except Exception:
        raise HTTPException(status_code=500, detail="Failed to compute payment signature")

    if not hmac.compare_digest(expected, data.razorpay_signature):
        raise HTTPException(status_code=400, detail="Invalid payment signature")
    await db.razorpay_orders.update_one(
        {"razorpay_order_id": data.razorpay_order_id, "user_id": user["id"]},
        {"$set": {"status": "paid", "verified_at": now_iso(), "razorpay_payment_id": data.razorpay_payment_id}},
    )
    order_id_to_use = record.get("order_id") or data.order_id
    existing_order = await get_order_by_id(order_id_to_use)
    if existing_order:
        if existing_order.get("user_id") != user["id"]:
            raise HTTPException(status_code=403, detail="Insufficient privileges")
        await db.orders.update_one({"id": existing_order["id"]}, {"$set": {"payment_status": "paid"}})
        return strip_mongo_id({**existing_order, "payment_status": "paid"})
    order = await create_order_from_cart(
        user,
        record["address"],
        record["phone"],
        "razorpay",
        order_id=order_id_to_use,
        coins_used=record.get("coins_used", 0.0),
        wallet_used=record.get("wallet_used", 0.0),
        refund_wallet_used=record.get("refund_wallet_used", 0.0),
    )
    return order

@api.get("/orders")
async def list_orders(user=Depends(get_current_user)):
    if user["role"] == "customer":
        query = {"user_id": user["id"]}
    elif user["role"] == "seller":
        query = {"seller_ids": user["id"]}
    else:
        query = {}
    orders = await db.orders.find(query, {"_id": 0}).to_list(length=None)
    return orders

@api.get("/orders/{order_id}")
async def get_order(order_id: str, user=Depends(get_current_user)):
    order = await get_order_by_id(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if user["role"] == "customer" and order["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    if user["role"] == "seller" and user["id"] not in order.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    if "total" not in order:
        order["total"] = order.get("total_amount", 0)
    return order

@api.get("/orders/{order_id}/invoice")
async def get_order_invoice(order_id: str, user=Depends(get_current_user)):
    order = await get_order_by_id(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if user["role"] == "customer" and order["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    if user["role"] == "seller" and user["id"] not in order.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Insufficient privileges")

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=20, leftMargin=20, topMargin=20, bottomMargin=20)
    styles = getSampleStyleSheet()
    title_style = styles["Heading1"]
    normal = styles["Normal"]
    story = []
    story.append(Paragraph(f"Order Invoice - {order['id']}", title_style))
    story.append(Spacer(1, 12))
    story.append(Paragraph(f"Order Date: {order.get('created_at', '')}", normal))
    story.append(Paragraph(f"Status: {order.get('status', '')}", normal))
    story.append(Paragraph(f"Total: ₹{order.get('total', 0):.2f}", normal))
    story.append(Paragraph(f"Payment: {order.get('payment_status', '')}", normal))
    story.append(Spacer(1, 16))
    story.append(Paragraph("Items", styles["Heading2"]))
    story.append(Spacer(1, 8))
    data = [["Product", "Qty", "Unit Price", "Subtotal"]]
    for item in order.get("items", []):
        subtotal = float(item.get("price", 0)) * int(item.get("qty", 0))
        data.append([item.get("title", ""), str(item.get("qty", 0)), f"₹{item.get('price', 0):.2f}", f"₹{subtotal:.2f}"])
    tbl = Table(data, colWidths=[220, 60, 80, 80])
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.grey),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
        ("ALIGN", (1, 1), (-1, -1), "CENTER"),
        ("GRID", (0, 0), (-1, -1), 0.5, colors.black),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
    ]))
    story.append(tbl)
    story.append(Spacer(1, 16))
    story.append(Paragraph(f"Shipping Address: {order.get('address', '')}", normal))
    story.append(Paragraph(f"Contact Phone: {order.get('phone', '')}", normal))
    doc.build(story)
    buffer.seek(0)
    return StreamingResponse(buffer, media_type="application/pdf", headers={"Content-Disposition": f"attachment; filename=invoice_{order['id']}.pdf"})

@api.get("/notifications")
async def get_notifications(unread_only: bool = False, user=Depends(get_current_user)):
    query = {"user_id": user["id"]}
    if unread_only:
        query["read"] = False
    notifications = await db.notifications.find(query, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    unread = await db.notifications.count_documents({"user_id": user["id"], "read": False})
    return {"items": notifications, "unread": unread}

@api.post("/notifications/{notification_id}/read")
async def mark_notification_read(notification_id: str, user=Depends(get_current_user)):
    result = await db.notifications.update_one({"id": notification_id, "user_id": user["id"]}, {"$set": {"read": True}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Notification not found")
    notification = await db.notifications.find_one({"id": notification_id, "user_id": user["id"]}, {"_id": 0})
    return notification

@api.post("/notifications/read-all")
async def mark_all_notifications_read(user=Depends(get_current_user)):
    await db.notifications.update_many({"user_id": user["id"]}, {"$set": {"read": True}})
    return {"ok": True}

@api.get("/wishlist")
async def get_wishlist(user=Depends(get_current_user)):
    wish = await db.wishlist.find_one({"user_id": user["id"]})
    items = []
    for row in (wish or {}).get("items", []):
        product = await get_product_by_id(row["product_id"])
        if product and product.get("approval_status") == "approved":
            seller = await get_user_by_id(product.get("seller_id"))
            items.append({
                "product_id": product["id"],
                "product": {
                    "id": product["id"],
                    "title": product["title"],
                    "price": product["price"],
                    "image_url": product["image_url"],
                    "stock": product["stock"],
                    "seller_name": seller.get("name") if seller else None,
                },
            })
    return {"items": items}

@api.post("/wishlist/add")
async def add_wishlist(item: WishlistItemIn, user=Depends(get_current_user)):
    product = await get_product_by_id(item.product_id)
    if not product or product.get("approval_status") != "approved":
        raise HTTPException(status_code=404, detail="Product not found")
    await db.wishlist.update_one({"user_id": user["id"]}, {"$addToSet": {"items": {"product_id": item.product_id}}}, upsert=True)
    return {"ok": True}

@api.post("/wishlist/remove")
async def remove_wishlist(item: WishlistItemIn, user=Depends(get_current_user)):
    await db.wishlist.update_one({"user_id": user["id"]}, {"$pull": {"items": {"product_id": item.product_id}}})
    return {"ok": True}

@api.get("/coins/balance")
async def get_coins_balance(user=Depends(get_current_user)):
    return {"balance": float(user.get("coins_balance", 0.0))}

@api.get("/wallets/summary")
async def get_wallet_summary_route(user=Depends(get_current_user)):
    summary = await get_wallet_summary(user["id"])
    return summary or {"coins_balance": 0.0, "wallet_balance": 0.0, "refund_wallet_balance": 0.0, "available_balance": 0.0, "pending_balance": 0.0}

@api.get("/wallets/transactions")
async def get_wallet_transactions(currency: Optional[str] = None, user=Depends(get_current_user)):
    if currency and currency not in {"coins", "wallet", "refund", "available", "pending"}:
        raise HTTPException(status_code=400, detail="Invalid currency filter")
    txns = await list_wallet_transactions(user["id"], currency=currency)
    return {"transactions": txns}

@api.post("/coins/use")
async def use_coins(data: CoinsTransactionIn, user=Depends(get_current_user)):
    amount = float(data.amount)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")
    current_balance = float(user.get("coins_balance", 0.0))
    if amount > current_balance:
        raise HTTPException(status_code=400, detail="Insufficient coins")
    new_balance = round(current_balance - amount, 2)
    await db.users.update_one({"id": user["id"]}, {"$set": {"coins_balance": new_balance}})
    await create_user_notification(user["id"], "Coins used", f"You used {int(amount)} coins for {data.reason}.", "coins")
    return {"new_balance": new_balance}

@api.get("/products/{product_id}/reviews")
async def get_product_reviews(product_id: str):
    reviews = await db.reviews.find({"product_id": product_id}, {"_id": 0}).to_list(length=None)
    if not reviews:
        return {"reviews": [], "avg_rating": 0.0, "total_reviews": 0}
    avg_rating = sum(r.get("rating", 0) for r in reviews) / len(reviews)
    return {"reviews": reviews, "avg_rating": round(avg_rating, 1), "total_reviews": len(reviews)}

@api.post("/products/{product_id}/reviews")
async def add_product_review(product_id: str, data: ReviewIn, user=Depends(get_current_user)):
    if user["role"] != "customer":
        raise HTTPException(status_code=403, detail="Only customers can post reviews")
    product = await get_product_by_id(product_id)
    if not product or product.get("approval_status") != "approved":
        raise HTTPException(status_code=404, detail="Product not found")
    review_doc = {
        "id": f"review_{uuid.uuid4().hex[:12]}",
        "product_id": product_id,
        "user_id": user["id"],
        "user_name": user["name"],
        "rating": data.rating,
        "comment": data.comment,
        "created_at": now_iso(),
    }
    await db.reviews.insert_one(review_doc)
    new_balance = float(user.get("coins_balance", 0)) + 10
    await db.users.update_one({"id": user["id"]}, {"$set": {"coins_balance": new_balance}})
    await create_user_notification(user["id"], "Review posted", f"You earned 10 coins for reviewing {product['title']}", "coins", ref_id=product_id)
    return strip_mongo_id(review_doc)

@api.post("/orders/{order_id}/status")
async def update_order_status(order_id: str, data: OrderStatusIn, user=Depends(get_current_user)):
    order = await db.orders.find_one({"id": order_id})
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if user["role"] == "seller" and user["id"] not in order.get("seller_ids", []):
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    # Sellers may update an order to 'shipped' or 'delivered' for their items
    if user["role"] == "seller" and data.status not in ("shipped", "delivered"):
        raise HTTPException(status_code=403, detail="Sellers can only update to shipped or delivered")
    if user["role"] == "customer":
        raise HTTPException(status_code=403, detail="Customers cannot update orders")
    update_fields = {"status": data.status}
    notification_title = None
    notification_body = None
    if data.status == "shipped":
        tracking_number = f"MEW{uuid.uuid4().hex[:8].upper()}"
        update_fields["tracking_number"] = tracking_number
        notification_title = "Order shipped"
        notification_body = f"Your order {order_id} has been shipped. Tracking: {tracking_number}"
    elif data.status == "delivered":
        notification_title = "Order delivered"
        notification_body = f"Your order {order_id} has been delivered."
    await db.orders.update_one({"id": order_id}, {"$set": update_fields})
    updated = await db.orders.find_one({"id": order_id}, {"_id": 0})
    if notification_title:
        await create_user_notification(order["user_id"], notification_title, notification_body, "order", ref_id=order_id)
    if data.status == "delivered":
        await create_payouts_for_order(updated)
    return updated

@api.post("/admin/commission")
async def admin_set_commission(data: dict, admin=Depends(require_roles("admin"))):
    rate = data.get("rate")
    if rate is None:
        raise HTTPException(status_code=400, detail="rate is required")
    await set_commission_rate(float(rate))
    return {"commission_rate": float(rate)}

@api.get("/admin/commission")
async def admin_get_commission(admin=Depends(require_roles("admin"))):
    rate = await get_commission_rate()
    return {"commission_rate": rate}

@api.get("/admin/payouts")
async def admin_payouts(status: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {}
    if status:
        query["status"] = status
    payouts = await db.payouts.find(query, {"_id": 0}).to_list(length=None)
    return payouts

@api.post("/admin/payouts/{payout_id}/pay")
async def admin_mark_payout_paid(payout_id: str, admin=Depends(require_roles("admin"))):
    payout = await db.payouts.find_one({"id": payout_id})
    if not payout:
        raise HTTPException(status_code=404, detail="Payout not found")
    if payout.get("status") == "paid":
        return strip_mongo_id(payout)
    amount = float(payout.get("amount", 0.0))
    seller_id = payout.get("seller_id")
    await db.payouts.update_one({"id": payout_id}, {"$set": {"status": "paid", "paid_at": now_iso()}})
    await db.users.update_one({"id": seller_id}, {"$inc": {"pending_balance": -amount, "available_balance": amount}})
    await create_wallet_transaction(seller_id, -amount, "pending", "debit", "seller_payout_released", related_id=payout_id)
    await create_wallet_transaction(seller_id, amount, "available", "credit", "seller_payout_released", related_id=payout_id)
    payout = await db.payouts.find_one({"id": payout_id}, {"_id": 0})
    return payout

@api.post("/returns")
async def create_return(data: ReturnIn, user=Depends(get_current_user)):
    order = await get_order_by_id(data.order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if user["role"] == "customer" and order["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Insufficient privileges")
    refund_amount = round(sum(item.get("price", 0) * item.get("qty", 0) for item in order.get("items", [])), 2)
    return_doc = {
        "id": f"return_{uuid.uuid4().hex[:12]}",
        "order_id": data.order_id,
        "user_id": user["id"],
        "user_name": user.get("name"),
        "reason": data.reason,
        "status": "requested",
        "refund_amount": refund_amount,
        "refund_txn": None,
        "seller_ids": order.get("seller_ids", []),
        "created_at": now_iso(),
    }
    await db.returns.insert_one(return_doc)
    return strip_mongo_id(return_doc)

@api.get("/returns")
async def list_returns(status_filter: Optional[str] = None, user=Depends(get_current_user)):
    if user["role"] == "customer":
        query = {"user_id": user["id"]}
    elif user["role"] == "seller":
        query = {"seller_ids": user["id"]}
    else:
        query = {}
    if status_filter:
        query["status"] = status_filter
    returns = await db.returns.find(query, {"_id": 0}).to_list(length=None)
    return returns

@api.post("/returns/{return_id}/decision")
async def decide_return(return_id: str, data: KYCDecisionIn, admin=Depends(require_roles("admin"))):
    ret = await db.returns.find_one({"id": return_id})
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found")
    if ret.get("status") != "requested":
        raise HTTPException(status_code=400, detail="Return request cannot be updated")
    status = "approved" if data.approve else "rejected"
    await db.returns.update_one({"id": return_id}, {"$set": {"status": status, "decision_note": data.note or "", "decided_at": now_iso()}})
    updated = await db.returns.find_one({"id": return_id}, {"_id": 0})
    if status == "approved":
        await create_user_notification(ret["user_id"], "Return approved", f"Your return {return_id} has been approved.", "returns", ref_id=return_id)
    return updated

@api.post("/returns/{return_id}/pickup")
async def pickup_return(return_id: str, admin=Depends(require_roles("admin"))):
    ret = await db.returns.find_one({"id": return_id})
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found")
    if ret.get("status") != "approved":
        raise HTTPException(status_code=400, detail="Only approved returns can be marked picked up")
    await db.returns.update_one({"id": return_id}, {"$set": {"status": "picked_up", "picked_up_at": now_iso()}})
    updated = await db.returns.find_one({"id": return_id}, {"_id": 0})
    await create_user_notification(ret["user_id"], "Pickup complete", f"Your return {return_id} has been picked up.", "returns", ref_id=return_id)
    return updated

@api.post("/returns/{return_id}/refund")
async def refund_return(return_id: str, data: RefundIn, admin=Depends(require_roles("admin"))):
    ret = await db.returns.find_one({"id": return_id})
    if not ret:
        raise HTTPException(status_code=404, detail="Return request not found")
    if ret.get("status") not in ("approved", "picked_up"):
        raise HTTPException(status_code=400, detail="Only approved or picked up returns can be refunded")
    refund_txn = f"REFUND-{uuid.uuid4().hex[:12].upper()}"
    await db.returns.update_one({"id": return_id}, {"$set": {"status": "refunded", "refund_txn": refund_txn, "refund_note": data.note or "", "refunded_at": now_iso()}})
    await create_wallet_transaction(ret["user_id"], float(ret.get("refund_amount", 0.0)), "refund", "credit", "return_refund", related_id=return_id)
    updated = await db.returns.find_one({"id": return_id}, {"_id": 0})
    await create_user_notification(ret["user_id"], "Refund issued", f"Your return {return_id} has been refunded. Transaction: {refund_txn}", "refund", ref_id=return_id)
    return updated

@api.get("/admin/dashboard")
async def admin_dashboard(admin=Depends(require_roles("admin"))):
    users_count = await db.users.count_documents({})
    sellers_count = await db.users.count_documents({"role": "seller"})
    pending_kyc = await db.users.count_documents({"role": "seller", "kyc_status": "pending"})
    orders_count = await db.orders.count_documents({})
    products_count = await db.products.count_documents({"approval_status": "approved"})
    revenue_cursor = db.orders.aggregate([
        {"$match": {"status": {"$in": ["placed", "shipped", "delivered"]}}},
        {"$group": {"_id": None, "total": {"$sum": "$total_amount"}}}
    ])
    revenue_result = await revenue_cursor.to_list(length=1)
    revenue = revenue_result[0]["total"] if revenue_result else 0.0
    return {
        "users_count": users_count,
        "sellers_count": sellers_count,
        "pending_kyc": pending_kyc,
        "orders_count": orders_count,
        "products_count": products_count,
        "revenue": round(revenue, 2),
    }

@api.get("/admin/sellers")
async def admin_list_sellers(status_filter: Optional[str] = None, admin=Depends(require_roles("admin"))):
    query = {"role": "seller"}
    if status_filter:
        query["kyc_status"] = status_filter
    sellers = await db.users.find(query, {"_id": 0, "password_hash": 0}).to_list(length=None)
    return sellers

@api.post("/admin/sellers/{seller_id}/kyc")
async def admin_decide_kyc(seller_id: str, data: KYCDecisionIn, admin=Depends(require_roles("admin"))):
    status = "approved" if data.approve else "rejected"
    result = await db.users.update_one({"id": seller_id, "role": "seller"}, {"$set": {"kyc_status": status}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Seller not found")
    seller = await db.users.find_one({"id": seller_id}, {"_id": 0, "password_hash": 0})
    return seller

@api.get("/seller/dashboard")
async def seller_dashboard(user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can access this endpoint")

    products_count = await db.products.count_documents({"seller_id": user["id"]})
    seller_orders = await db.orders.find({"seller_ids": user["id"]}, {"_id": 0}).to_list(length=None)

    total_sales = 0.0
    recent_orders = []
    for order in seller_orders:
        seller_total = sum(
            float(item.get("line_total", 0))
            for item in order.get("items", [])
            if item.get("seller_id") == user["id"]
        )
        total_sales += seller_total
        recent_orders.append({
            "id": order["id"],
            "status": order.get("status", ""),
            "total": round(seller_total, 2),
            "created_at": order.get("created_at", ""),
        })

    recent_orders.sort(key=lambda o: o.get("created_at", ""), reverse=True)
    recent_orders = recent_orders[:5]

    return {
        "kyc_status": user.get("kyc_status"),
        "products_count": products_count,
        "total_sales": round(total_sales, 2),
        "total_orders": len(seller_orders),
        "recent_orders": recent_orders,
    }

@api.get("/seller/earnings")
async def seller_earnings(user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can access earnings")
    
    seller_id = user["id"]
    orders = await db.orders.find({"status": {"$in": ["placed", "shipped", "delivered"]}}, {"_id": 0}).to_list(length=None)
    
    # Filter orders that contain items from this seller
    seller_orders = []
    seller_revenue_items = []
    for order in orders:
        seller_items = [item for item in order.get("items", []) if item.get("seller_id") == seller_id]
        if seller_items:
            seller_orders.append(order)
            seller_revenue_items.extend(seller_items)
    
    # Calculate totals
    total_revenue = sum(float(item.get("line_total", 0)) for item in seller_revenue_items)
    orders_count = len(seller_orders)
    avg_order_value = round(total_revenue / orders_count, 2) if orders_count else 0.0
    
    # Delivered revenue (only from delivered orders)
    delivered_revenue = 0.0
    for order in seller_orders:
        if order.get("status") == "delivered":
            for item in order.get("items", []):
                if item.get("seller_id") == seller_id:
                    delivered_revenue += float(item.get("line_total", 0))
    
    # Pending payout (from pending payouts or unprocessed delivered orders)
    payouts = await db.payouts.find({"seller_id": seller_id}, {"_id": 0}).to_list(length=None)
    pending_payout = sum(float(p.get("amount", 0)) for p in payouts if p.get("status") == "pending")
    
    # Revenue by day (last 30 days)
    revenue_by_day_dict = {}
    for item in seller_revenue_items:
        try:
            order = next((o for o in seller_orders if any(i.get("product_id") == item.get("product_id") and i.get("seller_id") == seller_id for i in o.get("items", []))), None)
            if order:
                date_key = datetime.fromisoformat(order.get("created_at", now_iso())).date().isoformat()
            else:
                date_key = datetime.now(timezone.utc).date().isoformat()
        except Exception:
            date_key = datetime.now(timezone.utc).date().isoformat()
        revenue_by_day_dict[date_key] = revenue_by_day_dict.get(date_key, 0) + float(item.get("line_total", 0))
    
    # Build last 30 days array
    last_30 = []
    today = datetime.now(timezone.utc).date()
    for i in range(29, -1, -1):
        day = today - timedelta(days=i)
        last_30.append({"date": day.isoformat(), "revenue": round(revenue_by_day_dict.get(day.isoformat(), 0.0), 2)})
    
    # This month revenue
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    this_month = 0.0
    for order in seller_orders:
        try:
            order_date = datetime.fromisoformat(order.get("created_at", now_iso()))
            if order_date >= month_start:
                for item in order.get("items", []):
                    if item.get("seller_id") == seller_id:
                        this_month += float(item.get("line_total", 0))
        except Exception:
            pass
    
    return {
        "total_revenue": round(total_revenue, 2),
        "this_month": round(this_month, 2),
        "delivered_revenue": round(delivered_revenue, 2),
        "pending_payout": round(pending_payout, 2),
        "orders_count": orders_count,
        "avg_order_value": avg_order_value,
        "revenue_by_day": last_30,
    }

@api.get("/seller/payouts")
async def seller_payouts(user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can access payouts")
    payouts = await db.payouts.find({"seller_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(length=None)
    return {"payouts": payouts}

@api.post("/seller/payouts/request")
async def seller_request_payout(data: PayoutRequestIn, user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can request payouts")
    amount = round(float(data.amount), 2)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Amount must be greater than zero")
    current_balance = float(user.get("available_balance", 0.0))
    if amount > current_balance:
        raise HTTPException(status_code=400, detail="Insufficient available balance")
    payout_id = f"payout_{uuid.uuid4().hex[:12]}"
    payout = {
        "id": payout_id,
        "order_id": None,
        "seller_id": user["id"],
        "amount": amount,
        "commission_rate": 0.0,
        "status": "pending",
        "note": data.note,
        "requested_at": now_iso(),
        "created_at": now_iso(),
    }
    await db.payouts.insert_one(payout)
    await create_wallet_transaction(user["id"], -amount, "available", "debit", "seller_payout_requested", related_id=payout_id)
    await create_wallet_transaction(user["id"], amount, "pending", "credit", "seller_payout_requested", related_id=payout_id)
    await create_user_notification(user["id"], "Payout requested", f"Your payout request for ₹{amount} is pending approval.", "payout", ref_id=payout_id)
    return payout

@api.get("/seller/transactions")
async def seller_wallet_transactions(currency: Optional[str] = None, user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can access transactions")
    if currency and currency not in {"coins", "wallet", "refund", "available", "pending"}:
        raise HTTPException(status_code=400, detail="Invalid currency filter")
    txns = await list_wallet_transactions(user["id"], currency=currency)
    return {"transactions": txns}

@api.patch("/seller/products/{product_id}/stock")
async def seller_update_stock(product_id: str, data: StockUpdateIn, user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can update stock")
    if data.stock < 0:
        raise HTTPException(status_code=400, detail="Stock cannot be negative")
    result = await db.products.update_one({"id": product_id, "seller_id": user["id"]}, {"$set": {"stock": data.stock}})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    product = await db.products.find_one({"id": product_id}, {"_id": 0})
    return product

@api.post("/seller/products")
async def seller_create_product(data: ProductIn, user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can create products")
    if user.get("kyc_status") != "approved":
        raise HTTPException(status_code=403, detail="Seller KYC must be approved")
    category = await db.categories.find_one({"id": data.category_id})
    if not category:
        raise HTTPException(status_code=400, detail="Invalid category")
    product_id = f"prod_{uuid.uuid4().hex[:12]}"
    product_doc = {
        "id": product_id,
        "seller_id": user["id"],
        "title": data.title,
        "description": data.description,
        "price": data.price,
        "category_id": data.category_id,
        "image_url": data.image_url,
        "stock": data.stock,
        "approval_status": "approved",
        "created_at": now_iso(),
    }
    await db.products.insert_one(product_doc)
    return strip_mongo_id(product_doc)

@api.delete("/seller/products/{product_id}")
async def seller_delete_product(product_id: str, user=Depends(get_current_user)):
    if user["role"] != "seller":
        raise HTTPException(status_code=403, detail="Only sellers can delete products")
    result = await db.products.delete_one({"id": product_id, "seller_id": user["id"]})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Product not found")
    return {"ok": True}

# ---------- AUDIT LOGGING ENDPOINTS ----------
@api.get("/admin/audit/logs")
async def get_audit_logs(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=500),
    admin_id: Optional[str] = None,
    action: Optional[str] = None,
    resource_type: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    _=Depends(require_roles("admin"))
):
    """Get audit logs with filtering"""
    logs, total = await audit_logger.get_logs(
        skip=skip,
        limit=limit,
        admin_id=admin_id,
        action=action,
        resource_type=resource_type,
        start_date=start_date,
        end_date=end_date,
    )
    return {"logs": logs, "total": total, "skip": skip, "limit": limit}

@api.get("/admin/audit/logs/{log_id}")
async def get_audit_log(log_id: str, _=Depends(require_roles("admin"))):
    """Get specific audit log"""
    log = await audit_logger.get_log(log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Log not found")
    return log

@api.get("/admin/audit/summary")
async def get_audit_summary(_=Depends(require_roles("admin"))):
    """Get audit summary"""
    summary = await audit_logger.get_actions_summary()
    return {"actions": summary}

@api.post("/admin/audit/export")
async def export_audit_logs(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    _=Depends(require_roles("admin"))
):
    """Export audit logs as JSON"""
    logs, _ = await audit_logger.get_logs(
        skip=0,
        limit=10000,
        start_date=start_date,
        end_date=end_date,
    )
    
    json_str = __import__('json').dumps(logs, default=str, indent=2)
    buf = io.BytesIO(json_str.encode('utf-8'))
    
    return StreamingResponse(
        buf,
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="audit_logs.json"'}
    )

# ---------- BACKUP ENDPOINTS ----------
@api.post("/admin/backup/create")
async def create_backup(
    backup_name: Optional[str] = None,
    description: Optional[str] = None,
    admin=Depends(require_roles("admin"))
):
    """Create a new backup"""
    backup = await backup_manager.create_backup(
        admin_id=admin["id"],
        backup_name=backup_name,
        description=description,
    )
    
    # Log the action
    await audit_logger.log_action(
        admin_id=admin["id"],
        action="create_backup",
        resource_type="backup",
        resource_id=backup["id"],
        details=f"Created backup: {backup.get('name')}",
    )
    
    return backup

@api.get("/admin/backup/list")
async def list_backups(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=500),
    _=Depends(require_roles("admin"))
):
    """List all backups"""
    backups, total = await backup_manager.list_backups(skip=skip, limit=limit)
    return {"backups": backups, "total": total, "skip": skip, "limit": limit}

@api.get("/admin/backup/{backup_id}")
async def get_backup(backup_id: str, _=Depends(require_roles("admin"))):
    """Get backup details"""
    backup = await backup_manager.get_backup(backup_id)
    if not backup:
        raise HTTPException(status_code=404, detail="Backup not found")
    return backup

@api.get("/admin/backup/{backup_id}/download")
async def download_backup(backup_id: str, _=Depends(require_roles("admin"))):
    """Download backup as JSON file"""
    data = await backup_manager.export_backup(backup_id)
    if not data:
        raise HTTPException(status_code=404, detail="Backup not found")
    
    backup = await backup_manager.get_backup(backup_id)
    filename = f"backup_{backup['name'].replace(' ', '_')}.json"
    
    buf = io.BytesIO(data)
    return StreamingResponse(
        buf,
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'}
    )

@api.post("/admin/backup/{backup_id}/restore")
async def restore_backup(
    backup_id: str,
    collections: Optional[List[str]] = None,
    admin=Depends(require_roles("admin"))
):
    """Restore from backup"""
    result = await backup_manager.restore_backup(
        backup_id=backup_id,
        admin_id=admin["id"],
        collections_to_restore=collections,
    )
    
    if result.get("ok"):
        # Log the action
        await audit_logger.log_action(
            admin_id=admin["id"],
            action="restore_backup",
            resource_type="backup",
            resource_id=backup_id,
            details=f"Restored backup with collections: {result.get('restored_collections')}",
        )
    
    return result

@api.delete("/admin/backup/{backup_id}")
async def delete_backup(
    backup_id: str,
    admin=Depends(require_roles("admin"))
):
    """Delete a backup"""
    success = await backup_manager.delete_backup(backup_id)
    
    if success:
        # Log the action
        await audit_logger.log_action(
            admin_id=admin["id"],
            action="delete_backup",
            resource_type="backup",
            resource_id=backup_id,
            details="Deleted backup",
        )
        return {"ok": True}
    
    raise HTTPException(status_code=404, detail="Backup not found")

@api.post("/admin/backup/cleanup")
async def cleanup_backups(
    keep_count: int = Query(5, ge=1, le=50),
    admin=Depends(require_roles("admin"))
):
    """Clean up old backups, keep only the latest N"""
    deleted = await backup_manager.cleanup_old_backups(keep_count=keep_count)
    
    # Log the action
    await audit_logger.log_action(
        admin_id=admin["id"],
        action="cleanup_backups",
        resource_type="backup",
        resource_id="cleanup",
        details=f"Cleaned up backups, deleted {deleted} old backups, keeping {keep_count}",
    )
    
    return {"ok": True, "deleted_count": deleted}

@api.get("/admin/backup/statistics")
async def get_backup_statistics(_=Depends(require_roles("admin"))):
    """Get backup statistics"""
    return await backup_manager.get_backup_statistics()

# ---------- Brand Management ----------
@api.get("/admin/brands")
async def admin_list_brands(admin=Depends(require_roles("admin"))):
    """List all brands"""
    brands = await db.brands.find({}, {"_id": 0}).to_list(length=None)
    return brands

@api.post("/admin/brands")
async def admin_create_brand(data: BrandIn, admin=Depends(require_roles("admin"))):
    """Create a new brand"""
    existing = await db.brands.find_one({"name": data.name.strip()})
    if existing:
        raise HTTPException(status_code=400, detail="Brand already exists")
    brand = {
        "id": f"brand_{uuid.uuid4().hex[:12]}",
        "name": data.name.strip(),
        "logo_url": data.logo_url,
        "description": data.description,
        "created_at": now_iso(),
    }
    await db.brands.insert_one(brand)
    brand.pop("_id", None)
    return brand

@api.put("/admin/brands/{brand_id}")
async def admin_update_brand(brand_id: str, data: BrandIn, admin=Depends(require_roles("admin"))):
    """Update a brand"""
    update = {
        "name": data.name.strip(),
        "logo_url": data.logo_url,
        "description": data.description,
        "updated_at": now_iso(),
    }
    result = await db.brands.update_one({"id": brand_id}, {"$set": update})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Brand not found")
    brand = await db.brands.find_one({"id": brand_id}, {"_id": 0})
    return brand

@api.delete("/admin/brands/{brand_id}")
async def admin_delete_brand(brand_id: str, admin=Depends(require_roles("admin"))):
    """Delete a brand"""
    linked = await db.products.count_documents({"brand_id": brand_id})
    if linked > 0:
        raise HTTPException(status_code=400, detail="Cannot delete brand in use by products")
    result = await db.brands.delete_one({"id": brand_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Brand not found")
    return {"ok": True}

# ---------- Inventory Management ----------
@api.get("/admin/inventory")
async def admin_list_inventory(admin=Depends(require_roles("admin"))):
    """List inventory status for all products"""
    products = await db.products.find(
        {"approval_status": "approved"},
        {"_id": 0, "id": 1, "title": 1, "stock": 1, "price": 1}
    ).to_list(length=None)
    
    inventory = []
    for p in products:
        status = "In Stock" if p.get("stock", 0) > 10 else "Low Stock" if p.get("stock", 0) > 0 else "Out of Stock"
        inventory.append({
            "product_id": p["id"],
            "product_title": p.get("title"),
            "stock": p.get("stock", 0),
            "price": p.get("price", 0),
            "status": status,
        })
    return inventory

@api.post("/admin/inventory/{product_id}")
async def admin_update_inventory(product_id: str, data: InventoryIn, admin=Depends(require_roles("admin"))):
    """Update product stock/inventory"""
    product = await db.products.find_one({"id": product_id})
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    old_stock = product.get("stock", 0)
    await db.products.update_one({"id": product_id}, {"$set": {"stock": data.quantity, "updated_at": now_iso()}})
    
    # Log inventory transaction
    await db.inventory_transactions.insert_one({
        "id": f"inv_txn_{uuid.uuid4().hex[:12]}",
        "product_id": product_id,
        "old_stock": old_stock,
        "new_stock": data.quantity,
        "warehouse": data.warehouse or "default",
        "admin_id": admin["id"],
        "created_at": now_iso(),
    })
    
    updated = await db.products.find_one({"id": product_id}, {"_id": 0})
    return updated

@api.get("/admin/inventory/low-stock")
async def admin_low_stock_products(admin=Depends(require_roles("admin"))):
    """Get products with low stock"""
    products = await db.products.find(
        {"stock": {"$lt": 10}, "approval_status": "approved"},
        {"_id": 0, "id": 1, "title": 1, "stock": 1}
    ).sort("stock", 1).to_list(length=None)
    return products

# ---------- GST & Tax Reporting ----------
@api.get("/admin/tax/summary")
async def admin_tax_summary(admin=Depends(require_roles("admin"))):
    """Get GST and tax summary"""
    today = datetime.now(timezone.utc)
    thirty_days_ago = today - timedelta(days=30)
    
    orders = await db.orders.find(
        {
            "created_at": {"$gte": thirty_days_ago.isoformat()},
            "status": {"$in": ["placed", "shipped", "delivered"]}
        },
        {"_id": 0}
    ).to_list(length=None)
    
    total_revenue = sum(o.get("total_amount", 0) for o in orders)
    order_count = len(orders)
    
    # Calculate tax (assuming 18% GST)
    gst_rate = 0.18
    gst_amount = total_revenue * gst_rate / (1 + gst_rate)
    taxable_amount = total_revenue - gst_amount
    
    return {
        "period": f"Last 30 days ({thirty_days_ago.date()} to {today.date()})",
        "total_orders": order_count,
        "total_revenue": round(total_revenue, 2),
        "gst_rate": f"{gst_rate * 100:.0f}%",
        "gst_amount": round(gst_amount, 2),
        "taxable_amount": round(taxable_amount, 2),
    }

@api.post("/admin/tax/report")
async def admin_generate_tax_report(data: GSTReportIn, admin=Depends(require_roles("admin"))):
    """Generate detailed GST report for date range"""
    try:
        start_date = datetime.fromisoformat(data.start_date)
        end_date = datetime.fromisoformat(data.end_date)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use ISO format: YYYY-MM-DD")
    
    orders = await db.orders.find(
        {
            "created_at": {"$gte": start_date.isoformat(), "$lte": end_date.isoformat()},
            "status": {"$in": ["placed", "shipped", "delivered"]}
        },
        {"_id": 0}
    ).to_list(length=None)
    
    total_revenue = sum(o.get("total_amount", 0) for o in orders)
    gst_rate = 0.18
    gst_amount = total_revenue * gst_rate / (1 + gst_rate)
    
    report = {
        "id": f"tax_report_{uuid.uuid4().hex[:12]}",
        "gstin": data.gstin or "Not specified",
        "period_start": data.start_date,
        "period_end": data.end_date,
        "total_sales": round(total_revenue, 2),
        "total_orders": len(orders),
        "gst_rate": "18%",
        "gst_amount": round(gst_amount, 2),
        "generated_at": now_iso(),
        "generated_by": admin["id"],
    }
    
    # Store report
    await db.tax_reports.insert_one(report)
    report.pop("_id", None)
    return report

# ---------- Continue with all other routes from original server.py ----------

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

# [Include all the original startup seed code and other routes]

@app.on_event("startup")
async def startup():
    await ensure_indexes_and_seed()
    logger.info("Audit logger, backup manager, and seed data initialized")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
