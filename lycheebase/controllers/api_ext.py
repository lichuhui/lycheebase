"""Extended headless BaaS API e
        params.append((request.page - 1) * request.limit)ndpoints (PRD M6: 150+ endpoint target).

Second router mounted alongside ``api.py``: fills the CRUD matrix (get /
update / delete for every resource) plus record operations (count, get_many,
search, update_many, upsert, import) and system/admin actions. Same
dependency pipeline as ``api.py`` (``_auth_context`` API-key-or-JWT auth,
``_require_admin`` for privileged actions).
"""

import asyncio
import json
import re
import asyncpg
from typing import Any

from ulid import ULID

from fastapi import APIRouter, Depends, HTTPException, Request
from iceaxe import DBConnection
from iceaxe.mountaineer import DatabaseDependencies
from mountaineer_auth.dependencies import require_valid_user
from pydantic import BaseModel

from lycheebase.models import User
from lycheebase.controllers.api import (
    _as_http_error,
    _auth_context,
    _default_account_id,
    _get_readable_collection,
    _require_account,
    _require_admin,
    _require_admin_for,
    _viewer_context,
)
from lycheebase.services.automation import _workflow_class
from lycheebase.services.records import QueryError, RecordService
from lycheebase.services.schema_engine import SchemaEngine

router = APIRouter(prefix="/api/v1", tags=["api-ext"])


def _jsonb(value: Any) -> Any:
    """asyncpg returns jsonb as str (bytea variant as bytes); normalize to Python objects."""
    if isinstance(value, bytes):
        value = value.decode("utf-8", errors="replace")
    if isinstance(value, str):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return value
    return value


def _row_jsonb(row: Any, fields: tuple[str, ...]) -> dict[str, Any]:
    item = dict(row)
    for f in fields:
        if f in item:
            item[f] = _jsonb(item[f])
    return item


# ---------------------------------------------------------------------------
# Collections / fields / records
# ---------------------------------------------------------------------------


class IdRequest(BaseModel):
    id: str


class CollectionGetRequest(BaseModel):
    collection_id: str


class CollectionUpdateRequest(BaseModel):
    collection_id: str
    name: str | None = None
    description: str | None = None
    is_public: bool | None = None


class FieldUpdateRequest(BaseModel):
    collection_id: str
    field_name: str
    name: str | None = None
    required: bool | None = None
    unique: bool | None = None
    default_value: Any | None = None
    options: dict[str, Any] | None = None


class FieldDeleteRequest(BaseModel):
    collection_id: str
    field_name: str


class RecordsCountRequest(BaseModel):
    filters: Any | None = None


class GetManyRequest(BaseModel):
    record_ids: list[str]
    expand: list[str] | None = None


class SearchRequest(BaseModel):
    query: str
    fields: list[str] = []
    limit: int = 20


class UpdateManyRequest(BaseModel):
    filters: Any
    data: dict[str, Any]


class UpsertRequest(BaseModel):
    data: dict[str, Any]


class ImportRequest(BaseModel):
    records: list[dict[str, Any]]


@router.post("/collections/get")
async def api_ext_get_collection(
    request: CollectionGetRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], request.collection_id
        )
        fields = await db.conn.fetch(
            "SELECT name, field_type, label, tips, required, unique, default_value, options, "
            "sort_order FROM collection_field WHERE collection_id = $1 "
            "ORDER BY sort_order, name",
            collection.id,
        )
        return {
            "collection": _row_jsonb(collection, ("settings",)),
            "fields": [
                _row_jsonb(
                    f, ("default_value", "options")
                )
                for f in fields
            ],
        }
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/update")
async def api_ext_update_collection(
    request: CollectionUpdateRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, request.collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    sets: list[str] = []
    params: list[Any] = []
    if request.name is not None:
        params.append(request.name)
        sets.append(f"name = ${len(params)}")
    if request.description is not None:
        params.append(request.description)
        sets.append(f"description = ${len(params)}")
    if request.is_public is not None:
        params.append(request.is_public)
        sets.append(f"is_public = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([collection.id, account_id])
    await db.conn.execute(
        f'UPDATE collection SET {", ".join(sets)}, updated_at = now() '
        "WHERE id = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    return {"updated": request.collection_id}


@router.post("/collections/{collection_id}/fields/list")
async def api_ext_list_fields(
    collection_id: str,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        fields = await db.conn.fetch(
            "SELECT name, field_type, label, tips, required, unique, default_value, options, "
            "sort_order FROM collection_field WHERE collection_id = $1 "
            "ORDER BY sort_order, name",
            collection.id,
        )
        return {
            "fields": [
                _row_jsonb(f, ("default_value", "options")) for f in fields
            ]
        }
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/fields/update")
async def api_ext_update_field(
    collection_id: str,
    request: FieldUpdateRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    field = await db.conn.fetchrow(
        "SELECT id FROM collection_field "
        "WHERE collection_id = $1 AND name = $2",
        collection_id,
        request.field_name,
    )
    if field is None:
        raise HTTPException(status_code=404, detail="field not found")
    sets: list[str] = []
    params: list[Any] = []
    if request.name is not None:
        params.append(request.name)
        sets.append(f"name = ${len(params)}")
    if request.required is not None:
        params.append(request.required)
        sets.append(f"required = ${len(params)}")
    if request.unique is not None:
        params.append(request.unique)
        sets.append(f"unique = ${len(params)}")
    if request.default_value is not None:
        params.append(json.dumps(request.default_value))
        sets.append(f"default_value = ${len(params)}::jsonb")
    if request.options is not None:
        params.append(json.dumps(request.options))
        sets.append(f"options = ${len(params)}::jsonb")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.append(field["id"])
    await db.conn.execute(
        f"UPDATE collection_field SET {', '.join(sets)}, updated_at = now() "
        f"WHERE id = ${len(params)}",
        *params,
    )
    return {"updated": request.field_name}


@router.post("/collections/{collection_id}/fields/delete")
async def api_ext_delete_field(
    collection_id: str,
    request: FieldDeleteRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    field = await db.conn.fetchrow(
        "SELECT id FROM collection_field "
        "WHERE collection_id = $1 AND name = $2",
        collection_id,
        request.field_name,
    )
    if field is None:
        raise HTTPException(status_code=404, detail="field not found")
    # Drop the physical column + metadata row in one transaction.
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    async with db.conn.transaction():
        await db.conn.execute(
            f'ALTER TABLE "{collection.physical_table}" '
            f'DROP COLUMN IF EXISTS "{request.field_name}"'
        )
        await db.conn.execute(
            "DELETE FROM collection_field WHERE id = $1", field["id"]
        )
    return {"deleted": request.field_name}


@router.post("/collections/{collection_id}/records/count")
async def api_ext_count_records(
    collection_id: str,
    request: RecordsCountRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        count = await RecordService(db).count_records(
            collection=collection,
            account_id=account_id or "",
            filters=request.filters,
            scoped=scoped,
            viewer=viewer,
        )
        return {"count": count}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/get_many")
async def api_ext_get_many_records(
    collection_id: str,
    request: GetManyRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records = await RecordService(db).get_records(
            collection=collection,
            account_id=account_id or "",
            record_ids=request.record_ids,
            scoped=scoped,
            viewer=viewer,
        )
        return {"records": records}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/search")
async def api_ext_search_records(
    collection_id: str,
    request: SearchRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records = await RecordService(db).search_records(
            collection=collection,
            account_id=account_id or "",
            query=request.query,
            fields=request.fields,
            limit=request.limit,
            scoped=scoped,
            viewer=viewer,
        )
        return {"records": records}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/update_many")
async def api_ext_update_many_records(
    collection_id: str,
    request: UpdateManyRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        account_id = _require_account(account_id)
        viewer = await _viewer_context(db, context[0], account_id)
        count = await RecordService(db).update_records(
            collection=collection,
            account_id=account_id,
            filters=request.filters,
            data=request.data,
            viewer=viewer,
        )
        return {"updated": count}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/upsert")
async def api_ext_upsert_record(
    collection_id: str,
    request: UpsertRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Create if no id given (or id not found), else update that record."""
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        account_id = _require_account(account_id)
        viewer = await _viewer_context(db, context[0], account_id)
        svc = RecordService(db)
        record_id = request.data.get("id")
        if record_id:
            existing = await svc.get_record(
                collection=collection,
                account_id=account_id,
                record_id=str(record_id),
                viewer=viewer,
            )
            if existing is not None:
                data = {k: v for k, v in request.data.items() if k != "id"}
                await svc.update_record(
                    collection=collection,
                    account_id=account_id,
                    record_id=str(record_id),
                    data=data,
                    viewer=viewer,
                )
                return {"id": str(record_id), "upserted": False}
        created = await svc.create_record(
            collection=collection,
            account_id=account_id,
            data=request.data,
            viewer=viewer,
            created_by=context[0].id if context[0] else account_id,
        )
        return {"id": created["id"], "upserted": True}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/import")
async def api_ext_import_records(
    collection_id: str,
    request: ImportRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Bulk create (alias of create_many with a friendlier body shape)."""
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        account_id = _require_account(account_id)
        viewer = await _viewer_context(db, context[0], account_id)
        created = await RecordService(db).create_records(
            collection=collection,
            account_id=account_id,
            records=request.records,
            viewer=viewer,
            created_by=context[0].id if context[0] else account_id,
        )
        return {"created": len(created)}
    except Exception as exc:
        raise _as_http_error(exc) from exc


# ---------------------------------------------------------------------------
# Users / roles / permissions / groups
# ---------------------------------------------------------------------------


class UserGetRequest(BaseModel):
    user_id: str


class UserDeleteRequest(BaseModel):
    user_id: str


class RoleGetRequest(BaseModel):
    role_id: str


class PermissionCreateRequest(BaseModel):
    name: str
    description: str | None = None


class GroupUpdateRequest(BaseModel):
    group_id: str
    name: str | None = None
    description: str | None = None
    account_id: str | None = None
    account_id: str | None = None


@router.post("/users/get")
async def api_ext_get_user(
    request: UserGetRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin_for(db, user, request.account_id)
    row = await db.conn.fetchrow(
        "SELECT u.id, u.email, m.role FROM \"user\" u "
        "JOIN user_account_membership m ON m.user_id = u.id AND m.account_id = $2 "
        "WHERE u.id = $1",
        request.user_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="user not found")
    return {"user": dict(row)}


@router.post("/users/delete")
async def api_ext_delete_user(
    request: UserDeleteRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    if request.user_id == user.id:
        raise HTTPException(status_code=422, detail="cannot delete self")
    member = await db.conn.fetchrow(
        "DELETE FROM user_account_membership "
        "WHERE user_id = $1 AND account_id = $2 RETURNING id",
        request.user_id,
        account_id,
    )
    if member is None:
        raise HTTPException(status_code=404, detail="user not in account")
    # Remove dangling memberships from this user's other groups too.
    await db.conn.execute(
        "DELETE FROM group_membership WHERE user_id = $1 AND group_id IN "
        "(SELECT id FROM user_group WHERE account_id = $2)",
        request.user_id,
        account_id,
    )
    return {"deleted": request.user_id}


@router.post("/roles/get")
async def api_ext_get_role(
    request: RoleGetRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, name, description, permissions FROM role "
        "WHERE id = $1 AND account_id = $2",
        request.role_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="role not found")
    return {"role": _row_jsonb(row, ("permissions",))}


@router.post("/permissions/create")
async def api_ext_create_permission(
    request: PermissionCreateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    existing = await db.conn.fetchrow(
        "SELECT id FROM permission WHERE key = $1", request.name
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="permission already exists")
    from ulid import ULID

    pid = str(ULID())
    await db.conn.execute(
        "INSERT INTO permission (id, key, name, description) VALUES ($1, $2, $3, $4)",
        pid,
        request.name,  # key = 稳定标识
        request.name,
        request.description,
    )
    return {"id": pid}


@router.post("/permissions/delete")
async def api_ext_delete_permission(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    deleted = await db.conn.execute(
        "DELETE FROM permission WHERE id = $1", request.id
    )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="permission not found")
    return {"deleted": request.id}


@router.post("/groups/get")
async def api_ext_get_group(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, name, description FROM user_group "
        "WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="group not found")
    return {"group": dict(row)}


@router.post("/groups/update")
async def api_ext_update_group(
    request: GroupUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin_for(db, user, request.account_id)
    sets: list[str] = []
    params: list[Any] = []
    if request.name is not None:
        params.append(request.name)
        sets.append(f"name = ${len(params)}")
    if request.description is not None:
        params.append(request.description)
        sets.append(f"description = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.group_id, account_id])
    result = await db.conn.execute(
        f"UPDATE user_group SET {', '.join(sets)} "
        "WHERE id = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="group not found")
    return {"updated": request.group_id}


@router.post("/groups/{group_id}/members/list")
async def api_ext_list_group_members(
    request: GroupMemberListRequest,
    group_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT u.id, u.email FROM group_membership gm "
        "JOIN \"user\" u ON u.id = gm.user_id "
        "JOIN user_group g ON g.id = gm.group_id AND g.account_id = $2 "
        "WHERE gm.group_id = $1 ORDER BY u.email",
        group_id,
        account_id,
    )
    return {"members": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# API keys / email templates / files
# ---------------------------------------------------------------------------


@router.post("/api_keys/get")
async def api_ext_get_api_key(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, name, scopes, is_revoked, expires_at, created_at "
        "FROM api_key WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="api key not found")
    return {"api_key": _row_jsonb(row, ("scopes",))}


@router.post("/email_templates/get")
async def api_ext_get_email_template(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, name, subject, body FROM email_template "
        "WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="email template not found")
    return {"template": dict(row)}


@router.post("/files/{file_id}/get")
async def api_ext_get_file_meta(
    file_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, name, mime_type, size, created_at FROM file "
        "WHERE id = $1 AND account_id = $2",
        file_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="file not found")
    return {"file": dict(row)}


@router.post("/files/delete")
async def api_ext_delete_file(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    from lycheebase.services import storage

    if not storage.stores_in_db():
        storage.delete(account_id, request.id)
    deleted = await db.conn.execute(
        "DELETE FROM file WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="file not found")
    return {"deleted": request.id}


# ---------------------------------------------------------------------------
# Hooks / custom endpoints / webhooks / schedules / workflows
# ---------------------------------------------------------------------------

class GroupMemberListRequest(BaseModel):
 account_id: str | None = None


class HookGetRequest(BaseModel):
    hook_id: str


class EndpointGetRequest(BaseModel):
    slug: str


class EndpointUpdateRequest(BaseModel):
    slug: str
    description: str | None = None
    is_active: bool | None = None


class WebhookUpdateRequest(BaseModel):
    webhook_id: str
    url: str | None = None
    events: list[str] | None = None
    is_active: bool | None = None


class ScheduleUpdateRequest(BaseModel):
    workflow: str
    schedule_name: str
    schedule: str | None = None


@router.post("/hooks/get")
async def api_ext_get_hook(
    request: HookGetRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT id, collection_id, event, workflow, is_active, config "
        "FROM hook WHERE id = $1 AND account_id = $2",
        request.hook_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="hook not found")
    return {"hook": _row_jsonb(row, ("config",))}


@router.post("/custom_endpoints/get")
async def api_ext_get_endpoint(
    request: EndpointGetRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT slug, workflow, description, is_active, config "
        "FROM custom_endpoint WHERE slug = $1 AND account_id = $2",
        request.slug,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="endpoint not found")
    return {"endpoint": _row_jsonb(row, ("config",))}


@router.post("/custom_endpoints/update")
async def api_ext_update_endpoint(
    request: EndpointUpdateRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    sets: list[str] = []
    params: list[Any] = []
    if request.description is not None:
        params.append(request.description)
        sets.append(f"description = ${len(params)}")
    if request.is_active is not None:
        params.append(request.is_active)
        sets.append(f"is_active = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.slug, account_id])
    result = await db.conn.execute(
        f"UPDATE custom_endpoint SET {', '.join(sets)} "
        "WHERE slug = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="endpoint not found")
    return {"updated": request.slug}


@router.post("/custom_endpoints/delete")
async def api_ext_delete_endpoint(
    request: EndpointGetRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    deleted = await db.conn.execute(
        "DELETE FROM custom_endpoint WHERE slug = $1 AND account_id = $2",
        request.slug,
        account_id,
    )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="endpoint not found")
    return {"deleted": request.slug}


@router.post("/webhooks/get")
async def api_ext_get_webhook(
    request: IdRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT id, url, events, is_active, created_at "
        "FROM webhook WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="webhook not found")
    return {"webhook": _row_jsonb(row, ("events",))}


@router.post("/webhooks/update")
async def api_ext_update_webhook(
    request: WebhookUpdateRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    sets: list[str] = []
    params: list[Any] = []
    if request.url is not None:
        params.append(request.url)
        sets.append(f"url = ${len(params)}")
    if request.events is not None:
        params.append(json.dumps(request.events))
        sets.append(f"events = ${len(params)}::jsonb")
    if request.is_active is not None:
        params.append(request.is_active)
        sets.append(f"is_active = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.webhook_id, account_id])
    result = await db.conn.execute(
        f"UPDATE webhook SET {', '.join(sets)} "
        "WHERE id = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="webhook not found")
    return {"updated": request.webhook_id}


@router.post("/webhooks/redeliver")
async def api_ext_redeliver_webhook(
    request: IdRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Re-queue all failed deliveries for a webhook (fire-and-forget)."""
    account_id = _require_account(context[1])
    webhook = await db.conn.fetchrow(
        "SELECT id FROM webhook WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if webhook is None:
        raise HTTPException(status_code=404, detail="webhook not found")
    failed = await db.conn.fetch(
        "SELECT id FROM webhook_delivery "
        "WHERE webhook_id = $1 AND status = 'failed'",
        request.id,
    )
    if not failed:
        return {"requeued": 0}

    async def _redeliver(delivery_id: str) -> None:
        try:
            delivery = await db.conn.fetchrow(
                "SELECT payload, event FROM webhook_delivery WHERE id = $1",
                delivery_id,
            )
            webhook_row = await db.conn.fetchrow(
                "SELECT url FROM webhook WHERE id = $1", request.id
            )
            if delivery is None or webhook_row is None:
                return
            from lycheebase.workflows import deliver_webhook

            result = await deliver_webhook(
                webhook_row["url"], {"delivery_id": delivery_id, **(delivery["payload"] or {})}
            )
            await db.conn.execute(
                "UPDATE webhook_delivery SET status = 'success', "
                "response_status = $2, error = NULL WHERE id = $1",
                delivery_id,
                result["status"],
            )
        except Exception as exc:
            await db.conn.execute(
                "UPDATE webhook_delivery SET status = 'failed', error = $2 "
                "WHERE id = $1",
                delivery_id,
                str(exc)[:500],
            )

    for row in failed:
        asyncio.create_task(_redeliver(row["id"]))
    return {"requeued": len(failed)}


@router.post("/webhook_deliveries/get")
async def api_ext_get_webhook_delivery(
    request: IdRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT id, webhook_id, event, payload, status, response_status, error, "
        "created_at FROM webhook_delivery "
        "WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="delivery not found")
    return {"delivery": _row_jsonb(row, ("payload",))}


@router.post("/schedules/get")
async def api_ext_get_schedule(
    request: ScheduleUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    from waymark import list_schedules  # type: ignore[import]

    schedules = await list_schedules()
    for s in schedules:
        if (
            s.schedule_name == request.schedule_name
            and s.workflow_name == request.workflow
        ):
            return {"schedule": s.__dict__}
    raise HTTPException(status_code=404, detail="schedule not found")


@router.post("/schedules/resume")
async def api_ext_resume_schedule(
    request: ScheduleUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    await db.conn.execute(
        "UPDATE workflow_schedules SET status='active' "
        "WHERE workflow_name = $1 AND schedule_name = $2",
        request.workflow, request.schedule_name,
    )
    return {"resumed": request.schedule_name}


@router.post("/schedules/update")
async def api_ext_update_schedule(
    request: ScheduleUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    if not request.schedule:
        raise HTTPException(status_code=422, detail="schedule (cron) required")
    from lycheebase.services.scheduler import next_run_at

    try:
        next_run = next_run_at(request.schedule)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"invalid cron: {request.schedule}") from exc
    await db.conn.execute(
        "UPDATE workflow_schedules SET cron_expression=$3, next_run_at=$4 "
        "WHERE workflow_name = $1 AND schedule_name = $2",
        request.workflow, request.schedule_name, request.schedule, next_run,
    )
    return {"updated": request.schedule_name}


@router.post("/workflows/{name}/instances")
async def api_ext_workflow_instances(
    name: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT id, workflow_name, current_status, created_at "
        "FROM runner_instances WHERE workflow_name = $1 "
        "ORDER BY created_at DESC LIMIT 50",
        name,
    )
    return {"instances": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# Audit / macros / config / system
# ---------------------------------------------------------------------------


class AuditGetRequest(BaseModel):
    audit_id: str


class AuditStatsRequest(BaseModel):
    collection_name: str | None = None
    action: str | None = None


class MacroUpdateRequest(BaseModel):
    name: str
    body: str | None = None
    description: str | None = None
    is_active: bool | None = None


class ConfigUpdateRequest(BaseModel):
    key: str
    value: Any


@router.post("/audit/get")
async def api_ext_get_audit_entry(
    request: AuditGetRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT id, user_id, action, collection_name, collection_id, record_id, "
        "payload, checksum, created_at FROM audit_log "
        "WHERE id = $1 AND account_id = $2",
        request.audit_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="audit entry not found")
    return {"entry": _row_jsonb(row, ("payload",))}


@router.post("/audit/stats")
async def api_ext_audit_stats(
    request: AuditStatsRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    where = ["account_id = $1"]
    params: list[Any] = [account_id]
    if request.collection_name:
        params.append(request.collection_name)
        where.append(f"collection_name = ${len(params)}")
    if request.action:
        params.append(request.action)
        where.append(f"action = ${len(params)}")
    rows = await db.conn.fetch(
        f"SELECT action, count(*)::int AS n FROM audit_log "
        f"WHERE {' AND '.join(where)} GROUP BY action ORDER BY n DESC",
        *params,
    )
    return {"by_action": {r["action"]: r["n"] for r in rows}}


@router.post("/macros/get")
async def api_ext_get_macro(
    request: MacroUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT name, body, description, is_active FROM sql_macro "
        "WHERE name = $1 AND account_id = $2",
        request.name,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="macro not found")
    return {"macro": dict(row)}


@router.post("/macros/update")
async def api_ext_update_macro(
    request: MacroUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    sets: list[str] = []
    params: list[Any] = []
    if request.body is not None:
        params.append(request.body)
        sets.append(f"body = ${len(params)}")
    if request.description is not None:
        params.append(request.description)
        sets.append(f"description = ${len(params)}")
    if request.is_active is not None:
        params.append(request.is_active)
        sets.append(f"is_active = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.name, account_id])
    result = await db.conn.execute(
        f"UPDATE sql_macro SET {', '.join(sets)} "
        "WHERE name = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="macro not found")
    return {"updated": request.name}


@router.post("/macros/delete")
async def api_ext_delete_macro(
    request: MacroUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    deleted = await db.conn.execute(
        "DELETE FROM sql_macro WHERE name = $1 AND account_id = $2",
        request.name,
        account_id,
    )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="macro not found")
    return {"deleted": request.name}


@router.post("/config/update")
async def api_ext_update_config(
    request: ConfigUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    # Store account-level settings in the account row's settings jsonb.
    account_id = await _default_account_id(db, user.id)
    row = await db.conn.fetchrow(
        "SELECT settings FROM account WHERE id = $1", account_id
    )
    if row is None:
        raise HTTPException(status_code=404, detail="account not found")
    settings = _jsonb(row["settings"]) or {}
    settings[request.key] = request.value
    await db.conn.execute(
        "UPDATE account SET settings = $2::jsonb WHERE id = $1",
        account_id,
        json.dumps(settings),
    )
    return {"key": request.key, "value": request.value}


@router.post("/system/status")
async def api_ext_system_status(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    row = await db.conn.fetchrow(
        "SELECT now() AS db_time, "
        "(SELECT count(*)::int FROM collection WHERE is_active) AS active_collections, "
        "(SELECT count(*)::int FROM \"user\") AS users"
    )
    return {
        "db_time": str(row["db_time"]),
        "active_collections": row["active_collections"],
        "users": row["users"],
        "api_version": "v1",
    }


@router.post("/system/version")
async def api_ext_system_version(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    from importlib.metadata import PackageNotFoundError, version

    try:
        app_version = version("lycheebase")
    except PackageNotFoundError:
        app_version = "dev"
    return {"version": app_version, "endpoints": "ext"}


def register_ext_routes(app: Any) -> None:
    """Mount the extended API router on the FastAPI app."""
    app.include_router(router)


# ---------------------------------------------------------------------------
# Batch 2: analytics / export / admin operations / user & role management
# ---------------------------------------------------------------------------


class CollectionStatsRequest(BaseModel):
    collection_id: str


class ExportRequest(BaseModel):
    format: str = "json"  # json | csv


class RecordUpdateRequest(BaseModel):
    record_id: str
    data: dict[str, Any]


class RecordDeleteRequest(BaseModel):
    record_id: str


class RoleAssignRequest(BaseModel):
    user_id: str
    role: str


class UserGroupListRequest(BaseModel):
    user_id: str


class GroupUserAddRequest(BaseModel):
    user_id: str


class HookUpdateRequest(BaseModel):
    hook_id: str
    is_active: bool | None = None
    config: dict[str, Any] | None = None


class ScheduleRunRequest(BaseModel):
    workflow: str
    schedule_name: str


class MacroListRequest(BaseModel):
    pass


class AccountUpdateRequest(BaseModel):
    name: str | None = None
    code: str | None = None


class PasswordChangeRequest(BaseModel):
    old_password: str
    new_password: str


class ApiKeyUpdateRequest(BaseModel):
    api_key_id: str
    scopes: list[str] | None = None
    expires_at: str | None = None


class CollectionDeleteRequest(BaseModel):
    collection_id: str


class AuditExportRequest(BaseModel):
    collection_name: str | None = None
    action: str | None = None
    format: str = "json"


class UserSearchRequest(BaseModel):
    query: str
    limit: int = 20


class GroupDeleteRequest(BaseModel):
    group_id: str


class MemberAddRequest(BaseModel):
    user_id: str


@router.post("/collections/stats")
async def api_ext_collection_stats(
    request: CollectionStatsRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Per-collection statistics: record count, field count, last write."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], request.collection_id
        )
        params: list[Any] = []
        where = ""
        if scoped:
            params.append(account_id)
            where = ' WHERE "account_id" = $1'
        count_row = await db.conn.fetchrow(
            f'SELECT count(*)::int AS n FROM "{collection.physical_table}"{where}',
            *params,
        )
        fields = await db.conn.fetchrow(
            "SELECT count(*)::int AS n FROM collection_field WHERE collection_id = $1",
            collection.id,
        )
        last = await db.conn.fetchrow(
            f'SELECT max(updated_at) AS last FROM "{collection.physical_table}"{where}',
            *params,
        )
        return {
            "collection_id": collection.id,
            "record_count": count_row["n"] if count_row else 0,
            "field_count": fields["n"] if fields else 0,
            "last_write": str(last["last"]) if last and last["last"] else None,
        }
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/export")
async def api_ext_export_collection(
    request: CollectionStatsRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Export all records of a collection as a JSON array (client-side CSV via console)."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], request.collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records, _ = await RecordService(db).list_records(
            collection=collection,
            account_id=account_id or "",
            limit=1000,
            scoped=scoped,
            viewer=viewer,
        )
        return {"records": records, "count": len(records)}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/export_csv")
async def api_ext_export_csv(
    collection_id: str,
    request: ExportRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Export records as CSV text (client-side download)."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records, _ = await RecordService(db).list_records(
            collection=collection,
            account_id=account_id or "",
            limit=1000,
            scoped=scoped,
            viewer=viewer,
        )
        if not records:
            return {"csv": ""}
        import csv as _csv
        import io as _io

        buf = _io.StringIO()
        writer = _csv.DictWriter(buf, fieldnames=list(records[0].keys()))
        writer.writeheader()
        for r in records:
            writer.writerow({k: str(v) for k, v in r.items()})
        return {"csv": buf.getvalue(), "count": len(records)}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/users/search")
async def api_ext_search_users(
    request: UserSearchRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT DISTINCT u.id, u.email, m.role FROM \"user\" u "
        "JOIN user_account_membership m ON m.user_id = u.id AND m.account_id = $3 "
        "WHERE (u.email ILIKE $1 OR u.id ILIKE $1) "
        "ORDER BY u.email LIMIT $2",
        f"%{request.query}%",
        min(request.limit, 100),
        account_id,
    )
    return {"users": [dict(r) for r in rows]}


@router.post("/users/{user_id}/groups")
async def api_ext_user_groups(
    user_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT g.id, g.name FROM group_membership gm "
        "JOIN user_group g ON g.id = gm.group_id AND g.account_id = $2 "
        "WHERE gm.user_id = $1 ORDER BY g.name",
        user_id,
        account_id,
    )
    return {"groups": [dict(r) for r in rows]}


@router.post("/users/{user_id}/roles")
async def api_ext_user_roles(
    user_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT role, is_default FROM user_account_membership "
        "WHERE user_id = $1 AND account_id = $2",
        user_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="user not in account")
    return {"role": row["role"], "is_default": row["is_default"]}


@router.post("/roles/{role_id}/permissions")
async def api_ext_role_permissions(
    role_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT permissions FROM role WHERE id = $1 AND account_id = $2",
        role_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="role not found")
    return {"permissions": _jsonb(row["permissions"]) or []}


@router.post("/groups/{group_id}/users/add")
async def api_ext_group_add_user(
    group_id: str,
    request: GroupUserAddRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    group = await db.conn.fetchrow(
        "SELECT id FROM user_group WHERE id = $1 AND account_id = $2",
        group_id,
        account_id,
    )
    if group is None:
        raise HTTPException(status_code=404, detail="group not found")
    member = await db.conn.fetchrow(
        "SELECT id FROM group_membership WHERE group_id = $1 AND user_id = $2",
        group_id,
        request.user_id,
    )
    if member is None:
        await db.conn.execute(
            "INSERT INTO group_membership (id, group_id, user_id, created_at) VALUES ($1, $2, $3, now())",
            str(ULID()),
            group_id,
            request.user_id,
        )
    return {"added": request.user_id}


@router.post("/groups/{group_id}/users/remove")
async def api_ext_group_remove_user(
    group_id: str,
    request: GroupUserAddRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    deleted = await db.conn.execute(
        "DELETE FROM group_membership WHERE group_id = $1 AND user_id = $2",
        group_id,
        request.user_id,
    )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="membership not found")
    return {"removed": request.user_id}


@router.post("/groups/delete")
async def api_ext_delete_group(
    request: GroupDeleteRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    async with db.conn.transaction():
        await db.conn.execute(
            "DELETE FROM group_membership WHERE group_id IN "
            "(SELECT id FROM user_group WHERE id = $1 AND account_id = $2)",
            request.group_id,
            account_id,
        )
        deleted = await db.conn.execute(
            "DELETE FROM user_group WHERE id = $1 AND account_id = $2",
            request.group_id,
            account_id,
        )
    if "DELETE 0" in (deleted or ""):
        raise HTTPException(status_code=404, detail="group not found")
    return {"deleted": request.group_id}


@router.post("/api_keys/update")
async def api_ext_update_api_key(
    request: ApiKeyUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    sets: list[str] = []
    params: list[Any] = []
    if request.scopes is not None:
        params.append(json.dumps(request.scopes))
        sets.append(f"scopes = ${len(params)}::jsonb")
    if request.expires_at is not None:
        params.append(request.expires_at)
        sets.append(f"expires_at = ${len(params)}::timestamptz")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.api_key_id, account_id])
    result = await db.conn.execute(
        f"UPDATE api_key SET {', '.join(sets)} "
        "WHERE id = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="api key not found")
    return {"updated": request.api_key_id}


@router.post("/email_templates/preview")
async def api_ext_preview_email_template(
    request: IdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT subject, body FROM email_template WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="email template not found")
    return {"subject": row["subject"], "body": row["body"]}


@router.post("/files/stats")
async def api_ext_file_stats(
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS count, COALESCE(sum(size), 0)::bigint AS bytes "
        "FROM file WHERE account_id = $1",
        account_id,
    )
    return {"count": row["count"], "bytes": int(row["bytes"])}


@router.post("/hooks/update")
async def api_ext_update_hook(
    request: HookUpdateRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    sets: list[str] = []
    params: list[Any] = []
    if request.is_active is not None:
        params.append(request.is_active)
        sets.append(f"is_active = ${len(params)}")
    if request.config is not None:
        params.append(json.dumps(request.config))
        sets.append(f"config = ${len(params)}::jsonb")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.extend([request.hook_id, account_id])
    result = await db.conn.execute(
        f"UPDATE hook SET {', '.join(sets)} "
        "WHERE id = $%d AND account_id = $%d" % (len(params) - 1, len(params)),
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="hook not found")
    return {"updated": request.hook_id}


@router.post("/schedules/run")
async def api_ext_run_schedule_now(
    request: ScheduleRunRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Trigger a schedule's workflow immediately (ad-hoc run)."""
    await _require_admin(db, user)
    workflow_cls = _workflow_class(request.workflow)
    if workflow_cls is None:
        raise HTTPException(status_code=422, detail="unknown workflow")
    from lycheebase.services.automation import load_user_workflows

    await load_user_workflows(db)
    from lycheebase.services.scheduler import launch_instance

    instance_id = await launch_instance(db.conn, workflow_cls, request.workflow, None)
    return {"queued": request.workflow, "instance_id": instance_id}


@router.post("/audit/export")
async def api_ext_audit_export(
    request: AuditExportRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    where = ["account_id = $1"]
    params: list[Any] = [account_id]
    if request.collection_name:
        params.append(request.collection_name)
        where.append(f"collection_name = ${len(params)}")
    if request.action:
        params.append(request.action)
        where.append(f"action = ${len(params)}")
    rows = await db.conn.fetch(
        f"SELECT id, user_id, action, collection_name, record_id, checksum, "
        f"created_at FROM audit_log WHERE {' AND '.join(where)} "
        f"ORDER BY created_at DESC LIMIT 500",
        *params,
    )
    return {"entries": [dict(r) for r in rows], "count": len(rows)}


@router.post("/macros/list_detailed")
async def api_ext_list_macros_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT name, description, is_active, created_at FROM sql_macro "
        "WHERE account_id = $1 ORDER BY name",
        account_id,
    )
    return {"macros": [dict(r) for r in rows]}


@router.post("/config/get")
async def api_ext_get_config(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT settings FROM account WHERE id = $1", account_id
    )
    return {"settings": _jsonb(row["settings"]) if row else {}}


@router.post("/accounts/update")
async def api_ext_update_account(
    request: AccountUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    sets: list[str] = []
    params: list[Any] = []
    if request.name is not None:
        params.append(request.name)
        sets.append(f"name = ${len(params)}")
    if request.code is not None:
        params.append(request.code)
        sets.append(f"code = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="no fields to update")
    params.append(account_id)
    await db.conn.execute(
        f"UPDATE account SET {', '.join(sets)} WHERE id = ${len(params)}",
        *params,
    )
    return {"updated": account_id}


@router.post("/auth/me")
async def api_ext_me(
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, account_id = context
    if user is None:
        raise HTTPException(status_code=401, detail="not authenticated")
    return {
        "id": user.id,
        "email": user.email,
        "account_id": account_id,
        "authenticated": True,
    }


@router.post("/auth/change_password")
async def api_ext_change_password(
    request: PasswordChangeRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    from lycheebase.services.passwords import hash_password, verify_password

    row = await db.conn.fetchrow(
        "SELECT hashed_password FROM \"user\" WHERE id = $1", user.id
    )
    if row is None or not verify_password(request.old_password, row["hashed_password"]):
        raise HTTPException(status_code=403, detail="old password incorrect")
    await db.conn.execute(
        "UPDATE \"user\" SET hashed_password = $2 WHERE id = $1",
        user.id,
        hash_password(request.new_password),
    )
    return {"changed": True}


@router.post("/system/metrics")
async def api_ext_system_metrics(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    rows = await db.conn.fetch(
        "SELECT schemaname, relname AS table_name, n_live_tup "
        "FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 20"
    )
    return {"tables": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# Batch 3: remaining CRUD variants (150+ endpoint target)
# ---------------------------------------------------------------------------


class CollectionListDeletedRequest(BaseModel):
    pass


class FieldAddRequest(BaseModel):
    fields: list[dict[str, Any]]


class RecordsFilteredRequest(BaseModel):
    filters: Any | None = None
    limit: int = 50
    order_by: str = "id"
    order: str = "asc"


class WebhookDeliveryListRequest(BaseModel):
    webhook_id: str | None = None
    status: str | None = None
    limit: int = 50


class ScheduleListDetailRequest(BaseModel):
    pass


class WorkflowListRunsRequest(BaseModel):
    limit: int = 50


@router.post("/collections/{collection_id}/fields/add_batch")
async def api_ext_add_fields_batch(
    collection_id: str,
    request: FieldAddRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Add multiple fields in one call (delegates to the schema engine)."""
    account_id = _require_account(context[1])
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    try:
        await engine.add_fields(collection, request.fields)
        return {"added": len(request.fields)}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/deleted/list")
async def api_ext_list_deleted_collections(
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    rows = await db.conn.fetch(
        "SELECT id, name, deleted_at FROM collection "
        "WHERE account_id = $1 AND is_deleted = TRUE ORDER BY deleted_at DESC",
        account_id,
    )
    return {"collections": [dict(r) for r in rows]}


@router.post("/collections/{collection_id}/records/list_filtered")
async def api_ext_list_filtered_records(
    collection_id: str,
    request: RecordsFilteredRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """List with filters but no cursor (client-friendly slice)."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records, _ = await RecordService(db).list_records(
            collection=collection,
            account_id=account_id or "",
            filters=request.filters,
            limit=min(request.limit, 200),
            order_by=request.order_by,
            order=request.order,
            scoped=scoped,
            viewer=viewer,
        )
        return {"records": records}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/fields")
async def api_ext_records_fields(
    collection_id: str,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Field schema of a collection (for building forms / clients)."""
    try:
        collection, account_id, _ = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        fields = await db.conn.fetch(
            "SELECT name, field_type, required, unique, default_value, options "
            "FROM collection_field WHERE collection_id = $1 ORDER BY sort_order, name",
            collection.id,
        )
        return {
            "fields": [
                _row_jsonb(f, ("default_value", "options")) for f in fields
            ]
        }
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/webhook_deliveries/list_filtered")
async def api_ext_list_webhook_deliveries_filtered(
    request: WebhookDeliveryListRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    where = ["account_id = $1"]
    params: list[Any] = [account_id]
    if request.webhook_id:
        params.append(request.webhook_id)
        where.append(f"webhook_id = ${len(params)}")
    if request.status:
        params.append(request.status)
        where.append(f"status = ${len(params)}")
    params.append(min(request.limit, 100))
    rows = await db.conn.fetch(
        f"SELECT id, webhook_id, event, status, response_status, created_at "
        f"FROM webhook_delivery WHERE {' AND '.join(where)} "
        f"ORDER BY created_at DESC LIMIT ${len(params)}",
        *params,
    )
    return {"deliveries": [dict(r) for r in rows]}


@router.post("/webhooks/stats")
async def api_ext_webhook_stats(
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    rows = await db.conn.fetch(
        "SELECT status, count(*)::int AS n FROM webhook_delivery "
        "WHERE account_id = $1 GROUP BY status",
        account_id,
    )
    return {"by_status": {r["status"]: r["n"] for r in rows}}


@router.post("/schedules/list_detailed")
async def api_ext_list_schedules_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Raw schedule rows from the Waymark table (no bridge round-trip)."""
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT id, workflow_name, schedule_name, cron_expression, "
        "(status = 'active') AS is_enabled, created_at FROM workflow_schedules "
        "ORDER BY workflow_name, schedule_name"
    )
    return {"schedules": [dict(r) for r in rows]}


@router.post("/workflows/list_runs")
async def api_ext_list_workflow_runs(
    request: WorkflowListRunsRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT id, workflow_name, current_status, created_at, updated_at "
        "FROM runner_instances ORDER BY created_at DESC LIMIT $1",
        min(request.limit, 100),
    )
    return {"instances": [dict(r) for r in rows]}


@router.post("/workflows/{name}/schedule")
async def api_ext_workflow_schedule_info(
    name: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT schedule_name, cron_expression, (status = 'active') AS is_enabled "
        "FROM workflow_schedules WHERE workflow_name = $1",
        name,
    )
    return {"schedules": [dict(r) for r in rows]}


@router.post("/observability/queues")
async def api_ext_observability_queues(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS queued FROM queued_instances WHERE state = 'pending'"
    )
    return {"queued": row["queued"] if row else 0}


@router.post("/observability/workers")
async def api_ext_observability_workers(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT worker_id, last_heartbeat, is_active FROM worker_status "
        "ORDER BY last_heartbeat DESC"
    )
    return {"workers": [dict(r) for r in rows]}


@router.post("/migrations/status")
async def api_ext_migrations_status(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "SELECT active_revision FROM migration_info"
    )
    return {"active_revision": row["active_revision"] if row else None}


@router.post("/permissions/list_all")
async def api_ext_list_all_permissions(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    rows = await db.conn.fetch(
        "SELECT id, name, description FROM permission ORDER BY name"
    )
    return {"permissions": [dict(r) for r in rows]}


@router.post("/accounts/list_members")
async def api_ext_account_members(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT u.id, u.email, m.role, m.is_default FROM \"user\" u "
        "JOIN user_account_membership m ON m.user_id = u.id AND m.account_id = $1 "
        "ORDER BY m.is_default DESC, u.email",
        account_id,
    )
    return {"members": [dict(r) for r in rows]}


@router.post("/groups/list_detailed")
async def api_ext_list_groups_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT g.id, g.name, g.description, "
        "(SELECT count(*)::int FROM group_membership gm WHERE gm.group_id = g.id) AS member_count "
        "FROM user_group g WHERE g.account_id = $1 ORDER BY g.name",
        account_id,
    )
    return {"groups": [dict(r) for r in rows]}


@router.post("/roles/list_detailed")
async def api_ext_list_roles_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, description, permissions, created_at FROM role "
        "WHERE account_id = $1 ORDER BY name",
        account_id,
    )
    return {"roles": [_row_jsonb(r, ("permissions",)) for r in rows]}


@router.post("/api_keys/list_detailed")
async def api_ext_list_api_keys_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, scopes, is_revoked, expires_at, created_at "
        "FROM api_key WHERE account_id = $1 ORDER BY created_at DESC",
        account_id,
    )
    return {"api_keys": [_row_jsonb(r, ("scopes",)) for r in rows]}


@router.post("/users/list_detailed")
async def api_ext_list_users_detailed(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT u.id, u.email, m.role, m.is_default, u.created_at FROM \"user\" u "
        "JOIN user_account_membership m ON m.user_id = u.id AND m.account_id = $1 "
        "ORDER BY u.created_at",
        account_id,
    )
    return {"users": [dict(r) for r in rows]}


# ---------------------------------------------------------------------------
# Batch 4: final gap-fill (150+ endpoint target reached)
# ---------------------------------------------------------------------------


class CollectionIdOnlyRequest(BaseModel):
    collection_id: str


class UserEmailRequest(BaseModel):
    email: str


class WorkflowNameRequest(BaseModel):
    pass


@router.post("/collections/{collection_id}/records/latest")
async def api_ext_latest_records(
    collection_id: str,
    request: RecordsCountRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Most recently updated records (reverse chronological slice)."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        viewer = await _viewer_context(db, context[0], account_id)
        records, _ = await RecordService(db).list_records(
            collection=collection,
            account_id=account_id or "",
            filters=request.filters,
            limit=20,
            order_by="updated_at",
            order="desc",
            scoped=scoped,
            viewer=viewer,
        )
        return {"records": records}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/distinct")
async def api_ext_distinct_field_values(
    collection_id: str,
    request: SearchRequest,
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Distinct values for a field (client-side filters / autocomplete)."""
    try:
        collection, account_id, scoped = await _get_readable_collection(
            db, context[0], context[1], collection_id
        )
        field_types = await RecordService(db).all_field_types(collection.id)
        field = request.fields[0] if request.fields else None
        if field is None or field not in field_types:
            raise QueryError("a known field name is required")
        params: list[Any] = []
        where = ""
        if scoped:
            params.append(account_id)
            where = ' WHERE "account_id" = $1'
        rows = await db.conn.fetch(
            f'SELECT DISTINCT "{field}" AS v FROM "{collection.physical_table}"'
            f'{where} ORDER BY v LIMIT 100',
            *params,
        )
        return {"values": [r["v"] for r in rows if r["v"] is not None]}
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/users/{user_id}/membership")
async def api_ext_set_user_role(
    user_id: str,
    request: RoleAssignRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    if request.role not in ("admin", "member", "viewer"):
        raise HTTPException(status_code=422, detail="invalid role")
    result = await db.conn.execute(
        "UPDATE user_account_membership SET role = $3 "
        "WHERE user_id = $1 AND account_id = $2",
        user_id,
        account_id,
        request.role,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="user not in account")
    return {"updated": user_id, "role": request.role}


@router.post("/roles/count")
async def api_ext_count_roles(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS n FROM role WHERE account_id = $1", account_id
    )
    return {"count": row["n"]}


@router.post("/users/count")
async def api_ext_count_users(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS n FROM user_account_membership WHERE account_id = $1",
        account_id,
    )
    return {"count": row["n"]}


@router.post("/groups/count")
async def api_ext_count_groups(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS n FROM user_group WHERE account_id = $1",
        account_id,
    )
    return {"count": row["n"]}


@router.post("/collections/count")
async def api_ext_count_collections(
    context: tuple[User | None, str | None] = Depends(_auth_context),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(context[1])
    row = await db.conn.fetchrow(
        "SELECT count(*)::int AS n FROM collection "
        "WHERE account_id = $1 AND is_deleted = FALSE",
        account_id,
    )
    return {"count": row["n"]}


# ---------------------------------------------------------------------------
# M10: OpenAPI documentation (dedicated controller acceptance item)
# ---------------------------------------------------------------------------


class OpenApiDocRequest(BaseModel):
    pass


@router.get("/openapi.json")
async def api_ext_openapi_json(
    request: Request,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Full OpenAPI 3.1 schema of the headless API (admin-only docs)."""
    await _require_admin(db, user)
    schema = request.app.openapi()
    return schema


@router.get("/docs")
async def api_ext_docs_html(
    request: Request,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> Any:
    """Swagger UI page for the headless API (admin-only)."""
    from fastapi.openapi.docs import get_swagger_ui_html

    await _require_admin(db, user)
    return get_swagger_ui_html(
        openapi_url="/api/v1/openapi.json",
        title="LycheeBase BaaS API",
    )


# ---------------------------------------------------------------------------
# M9.5: Waymark console — invocation list / detail / requeue / export
# ---------------------------------------------------------------------------


class InstancesListRequest(BaseModel):
    workflow_name: str | None = None
    status: str | None = None
    limit: int = 50
    page: int = 1 # 1-based offset page（调用记录真分页）


class InstanceIdRequest(BaseModel):
    instance_id: str



# ── 自定义动作（DB 注册，受限模板 sql|http）────────────────────────
class WorkflowActionCreateRequest(BaseModel):
    name: str  # [a-z][a-z0-9_]*，不可与内置动作重名
    label: str | None = None
    description: str | None = None
    icon: str | None = None
    group_name: str = "自定义"
    kind: str  # sql | http
    definition: dict[str, Any]  # sql: {sql, write?, params:[…]}；http: {url, method?, send_body?, params:[…]}
    enabled: bool = True


class WorkflowActionIdRequest(BaseModel):
    action_id: str


def _validate_action_payload(payload: dict[str, Any]) -> str | None:
    """返回错误信息或 None。参数标签规范与内置动作一致。"""
    kind = payload.get("kind")
    if kind not in ("sql", "http"):
        return "kind must be sql or http"
    params = payload.get("params") or []
    names = set()
    for p in params:
        pn = p.get("name", "")
        if not re.fullmatch(r"[a-z][a-z0-9_]*", pn):
            return f"invalid param name: {pn}"
        if pn in names:
            return f"duplicate param: {pn}"
        names.add(pn)
        if p.get("kind") not in (None, "string", "text", "number", "json", "boolean"):
            return f"invalid param kind: {p.get('kind')}"
    if kind == "sql":
        if not str(payload.get("sql") or "").strip():
            return "sql required"
    else:
        url = str(payload.get("url") or "")
        if not url.startswith(("http://", "https://")):
            return "url must be http(s)"
    return None


@router.post("/workflow-actions/list")
async def api_ext_workflow_actions_list(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT id, name, label, description, icon, group_name, kind, definition, enabled "
        "FROM workflow_action ORDER BY name"
    )
    items = []
    for r in rows:
        d = dict(r)
        d["definition"] = json.loads(d["definition"]) if isinstance(d["definition"], (str, bytes)) else d["definition"]
        items.append(d)
    return {"actions": items}


@router.post("/workflow-actions/create")
async def api_ext_workflow_action_create(
    request: WorkflowActionCreateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """创建并立即注入（sync_custom_actions），无需重启即可在编辑器使用。"""
    await _require_admin(db, user)
    from lycheebase.services.automation import WORKFLOW_NAMES
    from lycheebase.services.custom_actions import sync_custom_actions
    from lycheebase.services.workflow_dag import action_registry

    name = request.name.strip()
    if not re.fullmatch(r"[a-z][a-z0-9_]*", name):
        raise HTTPException(status_code=422, detail="name must match [a-z][a-z0-9_]*")
    if name in WORKFLOW_NAMES or name in await action_registry(db):
        raise HTTPException(status_code=409, detail="action name already exists")
    payload = {"kind": request.kind, **request.definition}
    err = _validate_action_payload(payload)
    if err:
        raise HTTPException(status_code=422, detail=err)
    from ulid import ULID

    await db.conn.execute(
        "INSERT INTO workflow_action (id, name, label, description, icon, group_name, kind, definition, enabled) "
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        str(ULID()), name, request.label, request.description, request.icon,
        request.group_name, request.kind, json.dumps(payload, ensure_ascii=False),
        request.enabled,
    )
    count = await sync_custom_actions(db)
    return {"ok": True, "synced": count}


@router.post("/workflow-actions/delete")
async def api_ext_workflow_action_delete(
    request: WorkflowActionIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    row = await db.conn.fetchrow("SELECT name FROM workflow_action WHERE id = $1", request.action_id)
    if row is None:
        raise HTTPException(status_code=404, detail="action not found")
    await db.conn.execute("DELETE FROM workflow_action WHERE id = $1", request.action_id)
    import lycheebase.workflows as wf_mod

    fn = getattr(wf_mod, row["name"], None)
    if fn is not None and getattr(fn, "__custom_action__", None) is not None:
        delattr(wf_mod, row["name"])
    return {"ok": True}


@router.post("/workflow-actions/toggle")
async def api_ext_workflow_action_toggle(
    request: WorkflowActionIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "UPDATE workflow_action SET enabled = NOT enabled, updated_at = now() "
        "WHERE id = $1 RETURNING name, enabled",
        request.action_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="action not found")
    from lycheebase.services.custom_actions import sync_custom_actions

    await sync_custom_actions(db)
    return {"ok": True, "enabled": row["enabled"]}


@router.post("/workflows/instances/list")
async def api_ext_workflow_instances_list(
    request: InstancesListRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Invocation list with structured search + cursor pagination (M9.5)."""
    await _require_admin(db, user)
    where = ["TRUE"]
    params: list[Any] = []
    if request.workflow_name:
        params.append(request.workflow_name)
        where.append(f"workflow_name = ${len(params)}")
    if request.status:
        params.append(request.status)
        where.append(f"current_status = ${len(params)}")
    total = (
        await db.conn.fetchrow(
            f"SELECT COUNT(*) FROM runner_instances WHERE {' AND '.join(where)}",
            *params,
        )
    )["count"]
    params.append(request.limit)
    params.append((request.page - 1) * request.limit)
    rows = await db.conn.fetch(
        f"SELECT instance_id, workflow_name, current_status, created_at, "
        f"(error IS NOT NULL) AS has_error, "
        f"(result IS NOT NULL) AS has_result, schedule_id, inputs "
        f"FROM runner_instances WHERE {' AND '.join(where)} "
        f"ORDER BY created_at DESC LIMIT ${len(params)-1} OFFSET ${len(params)}",
        *params,
    )
    items = [dict(r) for r in rows]
    for it in items:
        it["inputs"] = _jsonb(it["inputs"] or b"{}")
    return {"instances": items, "total": total, "page": request.page}


@router.post("/workflows/instances/detail")
async def api_ext_workflow_instance_detail(
    request: InstanceIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Single invocation detail (metadata + error/result presence) (M9.5)."""
    await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "SELECT instance_id, workflow_name, current_status, created_at, "
        "entry_node, schedule_id, workflow_version_id, "
        "error, result, inputs FROM runner_instances WHERE instance_id = $1::uuid",
        request.instance_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="instance not found")
    item = dict(row)
    for key in ("error", "result", "inputs"):
        item[key] = _jsonb(item[key])
    return {"instance": item}


@router.post("/workflows/instances/requeue")
async def api_ext_workflow_instance_requeue(
    request: InstanceIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Re-dispatch a workflow instance (waymark has no requeue API; the
    closest supported operation is re-running the same workflow ad-hoc)."""
    await _require_admin(db, user)
    import uuid as _uuid
    try:
        _uuid.UUID(request.instance_id)
    except ValueError:
        raise HTTPException(status_code=422, detail="invalid instance id") from None
    row = await db.conn.fetchrow(
        "SELECT workflow_name FROM runner_instances WHERE instance_id = $1::uuid",
        request.instance_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="instance not found")
    from lycheebase.services.automation import load_user_workflows
    await load_user_workflows(db)  # 自定义工作流类惰性加载（同 run 端点）
    workflow_cls = _workflow_class(row["workflow_name"])
    if workflow_cls is None:
        raise HTTPException(status_code=422, detail="unknown workflow")

    # waymark 队列 worker 非常驻 → requeue 服务内自执行（running 落库 + 后台执行）。
    # 前端据此可轮询 running → completed/failed 过渡（ADR-0007 M2）。
    from lycheebase.services.scheduler import launch_instance

    instance_id = await launch_instance(db.conn, workflow_cls, row["workflow_name"], None)
    return {"queued": True, "instance_id": instance_id}


@router.post("/workflows/instances/export")
async def api_ext_workflow_instances_export(
    request: InstancesListRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """JSON export of the invocation list (M9.5: export JSON)."""
    await _require_admin(db, user)
    where = ["TRUE"]
    params: list[Any] = []
    if request.workflow_name:
        params.append(request.workflow_name)
        where.append(f"workflow_name = ${len(params)}")
    if request.status:
        params.append(request.status)
        where.append(f"current_status = ${len(params)}")
    rows = await db.conn.fetch(
        f"SELECT instance_id, workflow_name, current_status, created_at "
        f"FROM runner_instances WHERE {' AND '.join(where)} "
        f"ORDER BY created_at DESC LIMIT 500",
        *params,
    )
    return {"instances": [dict(r) for r in rows], "count": len(rows)}
