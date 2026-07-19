"""
Backup and restore functionality for the Mewada Mart database
"""
from datetime import datetime, timezone
from typing import Dict, List, Optional, Any
from motor.motor_asyncio import AsyncIOMotorDatabase
import json
import io

class BackupManager:
    def __init__(self, db: AsyncIOMotorDatabase):
        self.db = db
        self.backups_collection = db["backups"]
        self.backup_data_collection = db["backup_data"]
    
    async def ensure_indexes(self):
        """Create indexes for backup tracking"""
        await self.backups_collection.create_index("created_at")
        await self.backups_collection.create_index("created_by")
        await self.backups_collection.create_index("status")
    
    async def create_backup(
        self,
        admin_id: str,
        backup_name: Optional[str] = None,
        description: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Create a backup of all important collections"""
        
        backup_id = f"backup_{datetime.now(timezone.utc).timestamp()}"
        if not backup_name:
            backup_name = f"Backup {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M')}"
        
        # Collections to backup
        collections_to_backup = [
            "users",
            "products", 
            "orders",
            "categories",
            "returns",
            "payouts",
            "settings",
            "coins",
            "addresses",
            "reviews",
            "wishlists",
            "notifications",
        ]
        
        backup_metadata = {
            "id": backup_id,
            "name": backup_name,
            "description": description or "",
            "created_at": datetime.now(timezone.utc).isoformat(),
            "created_by": admin_id,
            "status": "in_progress",
            "collections_backed_up": [],
            "total_size": 0,
            "doc_count": {},
        }
        
        await self.backups_collection.insert_one(backup_metadata)
        
        # Backup each collection
        total_docs = 0
        for collection_name in collections_to_backup:
            try:
                collection = self.db[collection_name]
                docs = await collection.find({}, {"_id": 0}).to_list(length=None)
                
                # Store backup data
                if docs:
                    await self.backup_data_collection.insert_one({
                        "backup_id": backup_id,
                        "collection": collection_name,
                        "data": docs,
                        "doc_count": len(docs),
                    })
                    backup_metadata["collections_backed_up"].append(collection_name)
                    backup_metadata["doc_count"][collection_name] = len(docs)
                    total_docs += len(docs)
            except Exception as e:
                print(f"Error backing up {collection_name}: {e}")
                continue
        
        # Update metadata with final status
        backup_metadata["status"] = "completed"
        backup_metadata["total_size"] = total_docs
        
        await self.backups_collection.update_one(
            {"id": backup_id},
            {"$set": backup_metadata}
        )
        
        return backup_metadata
    
    async def list_backups(
        self,
        skip: int = 0,
        limit: int = 50,
    ) -> tuple[List[Dict[str, Any]], int]:
        """List all backups"""
        
        total = await self.backups_collection.count_documents({})
        
        backups = await self.backups_collection.find({})\
            .sort("created_at", -1)\
            .skip(skip)\
            .limit(limit)\
            .to_list(length=limit)
        
        return backups, total
    
    async def get_backup(self, backup_id: str) -> Optional[Dict[str, Any]]:
        """Get backup details"""
        return await self.backups_collection.find_one({"id": backup_id})
    
    async def export_backup(self, backup_id: str) -> Optional[bytes]:
        """Export backup as JSON"""
        
        backup = await self.get_backup(backup_id)
        if not backup:
            return None
        
        # Get all backup data for this backup
        backup_data = await self.backup_data_collection.find(
            {"backup_id": backup_id}
        ).to_list(length=None)
        
        export_data = {
            "metadata": backup,
            "collections": {}
        }
        
        for item in backup_data:
            collection_name = item["collection"]
            export_data["collections"][collection_name] = item["data"]
        
        json_str = json.dumps(export_data, default=str, indent=2)
        return json_str.encode('utf-8')
    
    async def restore_backup(
        self,
        backup_id: str,
        admin_id: str,
        collections_to_restore: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        """Restore from backup"""
        
        backup = await self.get_backup(backup_id)
        if not backup:
            return {"ok": False, "error": "Backup not found"}
        
        # Get backup data
        backup_data = await self.backup_data_collection.find(
            {"backup_id": backup_id}
        ).to_list(length=None)
        
        if not backup_data:
            return {"ok": False, "error": "Backup data not found"}
        
        restored_collections = []
        error_collections = []
        
        for item in backup_data:
            collection_name = item["collection"]
            
            # Skip if not in restore list
            if collections_to_restore and collection_name not in collections_to_restore:
                continue
            
            try:
                collection = self.db[collection_name]
                data = item["data"]
                
                if data:
                    # Upsert documents by id
                    for doc in data:
                        if "id" in doc:
                            await collection.update_one(
                                {"id": doc["id"]},
                                {"$set": doc},
                                upsert=True
                            )
                    restored_collections.append(collection_name)
            except Exception as e:
                error_collections.append({
                    "collection": collection_name,
                    "error": str(e)
                })
        
        result = {
            "ok": len(error_collections) == 0,
            "restored_collections": restored_collections,
            "errors": error_collections,
            "restored_by": admin_id,
            "restored_at": datetime.now(timezone.utc).isoformat(),
        }
        
        # Log this restore in backups collection
        await self.backups_collection.update_one(
            {"id": backup_id},
            {"$set": {"last_restored": result}}
        )
        
        return result
    
    async def delete_backup(self, backup_id: str) -> bool:
        """Delete a backup"""
        
        # Delete metadata
        result = await self.backups_collection.delete_one({"id": backup_id})
        
        # Delete backup data
        await self.backup_data_collection.delete_many({"backup_id": backup_id})
        
        return result.deleted_count > 0
    
    async def cleanup_old_backups(self, keep_count: int = 5) -> int:
        """Keep only the last N backups"""
        
        # Get all backups sorted by date
        all_backups = await self.backups_collection.find({})\
            .sort("created_at", -1)\
            .to_list(length=None)
        
        if len(all_backups) <= keep_count:
            return 0
        
        # Delete old backups
        backups_to_delete = all_backups[keep_count:]
        deleted_count = 0
        
        for backup in backups_to_delete:
            if await self.delete_backup(backup["id"]):
                deleted_count += 1
        
        return deleted_count
    
    async def get_backup_statistics(self) -> Dict[str, Any]:
        """Get backup statistics"""
        
        all_backups = await self.backups_collection.find({})\
            .to_list(length=None)
        
        total_backups = len(all_backups)
        completed_backups = len([b for b in all_backups if b.get("status") == "completed"])
        failed_backups = len([b for b in all_backups if b.get("status") != "completed"])
        
        return {
            "total_backups": total_backups,
            "completed_backups": completed_backups,
            "failed_backups": failed_backups,
            "latest_backup": all_backups[0] if all_backups else None,
        }
