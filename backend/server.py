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

async def mock_send_email(to: str, subject: str, body: str, link: Optional[str] = None):
    logging.getLogger(__name__).info(f"[MOCK EMAIL] to={to} | subject={subject}")
    if link:
        logging.getLogger(__name__).info(f"[MOCK EMAIL] link={link}")
    logging.getLogger(__name__).info(f"[MOCK EMAIL] body={body}")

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

class RazorpayCreateIn(BaseModel):
    address: str
    phone: str

class RazorpayVerifyIn(BaseModel):
    order_id: str
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    coins_used: int = 0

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
    status: str

class ReturnIn(BaseModel):
    order_id: str
    reason: str
    item_product_ids: Optional[List[str]] = None

class WishlistItemIn(BaseModel):
    product_id: str

class ReviewIn(BaseModel):
    product_id: str
    rating: int = Field(ge=1, le=5)
    comment: str = Field(max_length=500)

class CoinsTransactionIn(BaseModel):
    amount: int
    reason: str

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
    )

# [Rest of auth routes, products, cart, etc. - keeping original code unchanged for brevity]
# Insert all the existing routes from the original server.py here...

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

# ---------- Continue with all other routes from original server.py ----------

@app.include_router(api)

@app.add_middleware(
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
    await audit_logger.ensure_indexes()
    await backup_manager.ensure_indexes()
    logger.info("Audit logger and backup manager initialized")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
