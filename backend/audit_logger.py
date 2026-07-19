"""
Audit logging system for admin actions
"""
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, Optional, List
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase
import json

class AuditLogger:
    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db
        self.audit_collection = db["admin_audit_logs"]
    
    async def ensure_indexes(self):
        """Create indexes for audit logs"""
        try:
            await self.audit_collection.create_index([("timestamp", 1)], name="timestamp_idx")
            await self.audit_collection.create_index([("admin_id", 1)], name="admin_id_idx")
            await self.audit_collection.create_index([("action", 1)], name="action_idx")
            await self.audit_collection.create_index([("resource_type", 1)], name="resource_type_idx")
            # TTL index for auto-deletion after 90 days
            await self.audit_collection.create_index(
                [("timestamp", 1)],
                name="timestamp_ttl",
                expireAfterSeconds=90*24*60*60,
            )
        except Exception as exc:
            # Ignore conflict if TTL or other indexes already exist with different options.
            from pymongo.errors import OperationFailure
            if isinstance(exc, OperationFailure) and "IndexOptionsConflict" in str(exc):
                return
            raise
    
    async def log_action(
        self,
        admin_id: str,
        action: str,  # e.g., "approve_product", "reject_kyc", "create_category"
        resource_type: str,  # e.g., "product", "kyc", "category", "user"
        resource_id: str,
        old_value: Optional[Dict[str, Any]] = None,
        new_value: Optional[Dict[str, Any]] = None,
        details: Optional[str] = None,
        ip_address: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Log an admin action"""
        
        log_entry = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "admin_id": admin_id,
            "action": action,
            "resource_type": resource_type,
            "resource_id": resource_id,
            "old_value": old_value,
            "new_value": new_value,
            "details": details,
            "ip_address": ip_address,
            "changes": self._compute_changes(old_value, new_value),
        }
        
        result = await self.audit_collection.insert_one(log_entry)
        log_entry["_id"] = result.inserted_id
        return log_entry
    
    def _compute_changes(self, old: Optional[Dict], new: Optional[Dict]) -> Dict[str, Any]:
        """Compute what changed between old and new values"""
        if not old or not new:
            return {}
        
        changes = {}
        all_keys = set(old.keys()) | set(new.keys())
        
        for key in all_keys:
            old_val = old.get(key)
            new_val = new.get(key)
            if old_val != new_val:
                changes[key] = {
                    "from": old_val,
                    "to": new_val
                }
        
        return changes
    
    async def get_logs(
        self,
        skip: int = 0,
        limit: int = 50,
        admin_id: Optional[str] = None,
        action: Optional[str] = None,
        resource_type: Optional[str] = None,
        start_date: Optional[str] = None,  # ISO format
        end_date: Optional[str] = None,    # ISO format
    ) -> tuple[List[Dict[str, Any]], int]:
        """Get audit logs with filtering"""
        
        query = {}
        
        if admin_id:
            query["admin_id"] = admin_id
        if action:
            query["action"] = action
        if resource_type:
            query["resource_type"] = resource_type
        
        if start_date or end_date:
            date_query = {}
            if start_date:
                date_query["$gte"] = start_date
            if end_date:
                date_query["$lte"] = end_date
            query["timestamp"] = date_query
        
        total = await self.audit_collection.count_documents(query)
        
        logs = await self.audit_collection.find(query)\
            .sort("timestamp", -1)\
            .skip(skip)\
            .limit(limit)\
            .to_list(length=limit)
        
        # Convert ObjectId to string
        for log in logs:
            log["_id"] = str(log["_id"])
        
        return logs, total
    
    async def get_log(self, log_id: str) -> Optional[Dict[str, Any]]:
        """Get a specific audit log"""
        from bson import ObjectId
        try:
            log = await self.audit_collection.find_one({"_id": ObjectId(log_id)})
            if log:
                log["_id"] = str(log["_id"])
            return log
        except:
            return None
    
    async def delete_old_logs(self, days: int = 90):
        """Delete logs older than specified days"""
        cutoff_date = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
        result = await self.audit_collection.delete_many({
            "timestamp": {"$lt": cutoff_date}
        })
        return result.deleted_count
    
    async def get_actions_summary(self) -> Dict[str, int]:
        """Get summary of actions"""
        pipeline = [
            {
                "$group": {
                    "_id": "$action",
                    "count": {"$sum": 1}
                }
            },
            {
                "$sort": {"count": -1}
            }
        ]
        result = await self.audit_collection.aggregate(pipeline).to_list(length=None)
        return {item["_id"]: item["count"] for item in result}
