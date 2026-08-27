"""Headless BaaS API (PRD §5.10 / M3 自动 CRUD API).

Machine-facing endpoints under ``/api/v1`` as type-safe JSON POST actions
(Pydantic-validated payloads, typed responses), mounted directly on the
FastAPI app next to the health routes. Auth via the mountaineer-auth
dependencies; records are scoped to the caller's default account membership.
Public collections are anonymously readable (``peek_user`` optional auth).

Note (R4): the PRD asks for ``@passthrough`` actions, but passthrough is
pinned to ``/internal/api/{controller}/{action}``. These routes use the same
FastAPI dependency pipeline (Pydantic bodies + Depends) with explicit
``/api/v1`` paths; the pattern is codified here as the project convention.
"""

from typing import Any

import asyncio
import json
import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from fastapi.responses import StreamingResponse  # type: ignore[import]
from iceaxe import DBConnection
from iceaxe.mountaineer import DatabaseDependencies
from mountaineer_auth.dependencies import peek_user, require_valid_user
from pydantic import BaseModel, Field as PydanticField

from lycheebase.models import User
from lycheebase.services.audit import write_audit
from lycheebase.services.macros import MacroContext, MacroEngine, MacroError
from lycheebase.services.api_key_auth import ApiKeyAuth, resolve_api_key
from lycheebase.services.automation import _workflow_class
from lycheebase.services.records import QueryError, RecordService
from lycheebase.services.rules import RuleDenied, RuleService
from lycheebase.services.schema_engine import SchemaEngine
from lycheebase.services.passwords import hash_password

router = APIRouter(prefix="/api/v1", tags=["api"])


# ---------------------------------------------------------------------------
# Request / response models
# ---------------------------------------------------------------------------


class FieldDef(BaseModel):
    name: str
    type: str
    label: str | None = None
    tips: str | None = None
    max_length: int | None = None
    pattern: str | None = None
    required: bool = False
    unique: bool = False
    default: Any | None = None
    support_default_search: bool | None = None  # 默认搜索（并入 options.support_default_search）
    encrypted: bool | None = None
    options: dict[str, Any] | None = None


class CreateCollectionRequest(BaseModel):
    name: str
    category: str = "general"
    display_name: str | None = None  # UI 与批量导入共用；缺省回退 name
    data_source: str = "user"  # "user" (UI) or "system" (platform-generated); not exposed in the create modal
    fields: list[FieldDef] = PydanticField(default_factory=list)
    description: str | None = None
    is_public: bool = False


class AddFieldsRequest(BaseModel):
    fields: list[FieldDef]



class UpdateCollectionRequest(BaseModel):
    name: str | None = None
    category: str | None = None
    display_name: str | None = None
    description: str | None = None
    is_public: bool | None = None
    data_source: str | None = None


class RemoveFieldRequest(BaseModel):
    field_name: str


class UpdateFieldRequest(BaseModel):
    field_name: str
    required: bool | None = None
    unique: bool | None = None
    support_default_search: bool | None = None
    encrypted: bool | None = None
    label: str | None = None
    tips: str | None = None
    options: dict | None = None


class DeleteCollectionRequest(BaseModel):
    collection_id: str


class ListCollectionsResponse(BaseModel):
    collections: list[dict[str, Any]]


class CreateRecordRequest(BaseModel):
    data: dict[str, Any]


class CreateManyRequest(BaseModel):
    records: list[dict[str, Any]]


class UpdateRecordRequest(BaseModel):
    data: dict[str, Any]


class ListRecordsRequest(BaseModel):
    ids: list[str] | None = None
    filters: Any | None = None
    order_by: str = "id"
    order: str = "asc"
    limit: int = 50
    cursor: str | None = None
    expand: list[str] | None = None


class ListRecordsResponse(BaseModel):
    records: list[dict[str, Any]]
    next_cursor: str | None = None


class GetRecordRequest(BaseModel):
    record_id: str
    expand: list[str] | None = None


class DeleteRecordRequest(BaseModel):
    record_id: str


class DeleteManyRequest(BaseModel):
    record_ids: list[str]


class AggregateRequest(BaseModel):
    aggregates: list[dict[str, Any]]
    filters: Any | None = None
    group_by: list[str] | None = None
    having: Any | None = None


# ---------------------------------------------------------------------------
# Dependencies
# ---------------------------------------------------------------------------


async def _auth_context(
    request: Request,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> tuple[User | None, str | None]:
    """Resolve (user, account_id) from an API key (Bearer lb_sk_) or JWT.

    API keys win when present; they yield an account context with no user so
    machine clients can read without a session. Returns (None, None) for
    anonymous requests (public collections only).
    """
    authorization = request.headers.get("authorization", "")
    if authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
        if token.startswith("lb_sk_"):
            auth: ApiKeyAuth | None = await resolve_api_key(db, token)
            if auth is None:
                raise HTTPException(status_code=401, detail="invalid api key")
            return None, auth.account_id
    if user is not None:
        account_id = await _default_account_id(db, user.id)
        return user, account_id
    return None, None


async def _default_account_id(
    db: DBConnection, user_id: str
) -> str | None:
    """The caller's default account (falls back to any membership)."""
    row = await db.conn.fetchrow(
        "SELECT account_id FROM user_account_membership "
        "WHERE user_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1",
        user_id,
    )
    return row["account_id"] if row else None


def _require_account(account_id: str | None) -> str:
    if not account_id:
        raise HTTPException(status_code=403, detail="no account membership")
    return account_id


async def _get_readable_collection(
    db: DBConnection,
    user: User | None,
    account_id: str | None,
    collection_id: str,
) -> tuple[Any, str | None, bool]:
    """Resolve a collection for reading.

    Authenticated (JWT or API key): account-scoped lookup. Anonymous: the
    collection must be public. Returns (collection, account_id, scoped).
    """
    engine = SchemaEngine(db)
    if account_id is not None:
        collection = await engine.get_collection(account_id, collection_id)
        if collection is None:
            raise HTTPException(status_code=404, detail="collection not found")
        return collection, account_id, True
    collection = await engine.get_public_collection(collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    return collection, None, False


async def _viewer_context(
    db: DBConnection, user: User | None, account_id: str | None
) -> MacroContext:
    """Macro/masking context for the caller (groups for pii_access)."""
    if user is None:
        return MacroContext()
    groups = [
        row["name"]
        for row in await db.conn.fetch(
            "SELECT g.name FROM group_membership gm "
            "JOIN user_group g ON g.id = gm.group_id "
            "WHERE gm.user_id = $1",
            user.id,
        )
    ]
    role_row = await db.conn.fetchrow(
        "SELECT role FROM user_account_membership "
        "WHERE user_id = $1 AND account_id = $2",
        user.id,
        account_id,
    )
    return MacroContext(
        user_id=user.id,
        account_id=account_id,
        role=role_row["role"] if role_row else None,
        groups=groups,
    )


async def _require_admin(db: DBConnection, user: User) -> str:
    """Resolve the caller's account and require the admin role."""
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT role FROM user_account_membership "
        "WHERE user_id = $1 AND account_id = $2",
        user.id,
        account_id,
    )
    if row is None or row["role"] != "admin":
        raise HTTPException(status_code=403, detail="admin role required")
    return account_id



async def _require_admin_for(db: DBConnection, user: User, account_id: str | None) -> str:
    """Resolve an account (explicit id or caller default) and require the admin role."""
    aid = _require_account(account_id or await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT role FROM user_account_membership WHERE user_id = $1 AND account_id = $2",
        user.id, aid,
    )
    if row is None or row["role"] != "admin":
        raise HTTPException(status_code=403, detail="admin role required")
    return aid

def _unwrap_exc(exc: Exception) -> Exception:
    """Peel iceaxe/asyncpg TaskGroup wrappers so the real error surfaces."""
    while type(exc).__name__ in ("ExceptionGroup", "BaseExceptionGroup") and getattr(exc, "exceptions", None):
        exc = getattr(exc, "exceptions")[0]
    return exc


def _as_http_error(exc: Exception) -> HTTPException:
    exc = _unwrap_exc(exc)
    if isinstance(exc, HTTPException):
        return exc
    if type(exc).__name__ == "UniqueViolationError":
        return HTTPException(
            status_code=422,
            detail=f"duplicate value violates unique constraint: {getattr(getattr(exc, 'diag', None), 'constraint_name', None) or 'unique'}"
        )
    if isinstance(exc, RuleDenied):
        return HTTPException(status_code=403, detail=str(exc))
    if isinstance(exc, (QueryError, ValueError)):
        return HTTPException(status_code=422, detail=str(exc))
    return HTTPException(status_code=500, detail=str(exc))


def _json_options(value: Any) -> dict | None:
    """Normalize options JSONB — asyncpg/iceaxe may hand it back as a JSON string."""
    import json
    if value is None:
        return None
    if isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            return json.loads(value)
        except (json.JSONDecodeError, TypeError):
            return None
    return None


# ---------------------------------------------------------------------------
# Collections
# ---------------------------------------------------------------------------


@router.post("/collections/create")
async def api_create_collection(
    request: CreateCollectionRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    try:
        collection = await engine.create_collection(
            account_id=account_id,
            name=request.name,
            category=request.category,
            display_name=request.display_name,
            data_source=request.data_source,
            fields=[f.model_dump() for f in request.fields],
            created_by=user.id,
            description=request.description,
            is_public=request.is_public,
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return collection.model_dump(mode="json")


@router.post("/collections/list")
async def api_list_collections(
    http_request: Request,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> ListCollectionsResponse:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    engine = SchemaEngine(db)
    collections = await engine.list_collections(account_id)
    # Batch the per-collection field lookup (was N+1 — one query per
    # collection; load testing showed it dominates list latency).
    fields_by_collection: dict[str, list[dict[str, Any]]] = {}
    if collections:
        # The field table is small (one row per field across all collections);
        # fetch it whole and partition in Python — parameterized ANY/IN list
        # queries hit iceaxe's custom codecs and mis-prepare on this shape.
        # SELECT * is deliberate: iceaxe's initialize_types registers custom
        # type codecs that break asyncpg's prepare for explicit column lists
        # on this connection (PostgresSyntaxError), while SELECT * resolves
        # server-side and works (see N+1 code path that used SELECT *).
        rows = await db.conn.fetch(
            "SELECT * FROM collection_field ORDER BY sort_order, created_at"
        )
        for row in rows:
            fields_by_collection.setdefault(row["collection_id"], []).append(
                {
                    "name": row["name"],
                    "type": row["field_type"],
                    "label": row.get("label"),
                    "tips": row.get("tips"),
                    "required": row["required"],
                    "unique": row["unique"],
                    "options": _json_options(row["options"]),
                }
            )
    payload = []
    for collection in collections:
        item = collection.model_dump(mode="json")
        item["fields"] = fields_by_collection.get(collection.id, [])
        payload.append(item)
    return ListCollectionsResponse(collections=payload)


@router.post("/collections/{collection_id}/fields/add")
async def api_add_fields(
    collection_id: str,
    request: AddFieldsRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    try:
        created = await engine.add_fields(
            collection, [f.model_dump() for f in request.fields]
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return {"fields": [f.model_dump(mode="json") for f in created]}


@router.post("/collections/{collection_id}/update")
async def api_update_collection(
    collection_id: str,
    request: UpdateCollectionRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    try:
        updated = await engine.update_collection(
            collection,
            name=request.name,
            category=request.category,
            display_name=request.display_name,
            description=request.description,
            is_public=request.is_public,
            data_source=request.data_source,
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return updated.model_dump(mode="json")


@router.post("/collections/{collection_id}/fields/remove")
async def api_remove_field(
    collection_id: str,
    request: RemoveFieldRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    try:
        await engine.remove_field(collection, request.field_name)
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return {"ok": True}


@router.post("/collections/{collection_id}/fields/update")
async def api_update_field(
    collection_id: str,
    request: UpdateFieldRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    try:
        field = await engine.update_field(
            collection,
            request.field_name,
            required=request.required,
            unique=request.unique,
            support_default_search=request.support_default_search,
        encrypted=request.encrypted,
            label=request.label,
            tips=request.tips,
        options=request.options,
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return field.model_dump(mode="json")


@router.post("/collections/delete")
async def api_delete_collection(
    request: DeleteCollectionRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Two-phase delete, phase 1: soft-delete metadata, returns record count."""
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection(account_id, request.collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    count = await engine.delete_collection(collection)
    return {"collection_id": collection.id, "deleted_records": count}


@router.post("/collections/finalize_deletion")
async def api_finalize_collection_deletion(
    request: DeleteCollectionRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Two-phase delete, phase 2: drop the physical table + metadata."""
    account_id = _require_account(await _default_account_id(db, user.id))
    engine = SchemaEngine(db)
    collection = await engine.get_collection_any(account_id, request.collection_id)
    if collection is None:
        raise HTTPException(status_code=404, detail="collection not found")
    await engine.finalize_collection_deletion(collection.id)
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Records (reads allow anonymous access to public collections)
# ---------------------------------------------------------------------------


@router.post("/collections/{collection_id}/records/create")
async def api_create_record(
    http_request: Request,
    collection_id: str,
    request: CreateRecordRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    collection, account_id, _ = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    resolved = _require_account(account_id)
    try:
        return await RecordService(db).create_record(
            collection=collection,
            account_id=resolved,
            created_by=(user.id if user else resolved),
            data=request.data,
            viewer=await _viewer_context(db, user, resolved),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc


@router.post("/collections/{collection_id}/records/create_many")
async def api_create_many_records(
    http_request: Request,
    collection_id: str,
    request: CreateManyRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    collection, account_id, _ = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    resolved = _require_account(account_id)
    try:
        records = await RecordService(db).create_records(
            collection=collection,
            account_id=resolved,
            created_by=(user.id if user else resolved),
            records=request.records,
            viewer=await _viewer_context(db, user, resolved),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return {"records": records}


@router.post("/collections/{collection_id}/records/list")
async def api_list_records(
    http_request: Request,
    collection_id: str,
    request: ListRecordsRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> ListRecordsResponse:
    user, account_id = await _auth_context(http_request, user, db)
    collection, account_id, scoped = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    try:
        records, next_cursor = await RecordService(db).list_records(
            collection=collection,
            account_id=account_id or "",
                        ids=request.ids,
filters=request.filters,
            order_by=request.order_by,
            order=request.order,
            limit=request.limit,
            cursor=request.cursor,
            expand=request.expand,
            scoped=scoped,
            viewer=await _viewer_context(db, user, account_id),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return ListRecordsResponse(records=records, next_cursor=next_cursor)


@router.post("/collections/{collection_id}/records/get")
async def api_get_record(
    http_request: Request,
    collection_id: str,
    request: GetRecordRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, account_id = await _auth_context(http_request, user, db)
    collection, account_id, scoped = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    record = await RecordService(db).get_record(
        collection=collection,
        account_id=account_id or "",
        record_id=request.record_id,
        expand=request.expand,
        scoped=scoped,
        viewer=await _viewer_context(db, user, account_id),
    )
    if record is None:
        raise HTTPException(status_code=404, detail="record not found")
    return record


@router.post("/collections/{collection_id}/records/update")
async def api_update_record(
    http_request: Request,
    collection_id: str,
    request: UpdateRecordRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    collection, account_id, _ = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    resolved = _require_account(account_id)
    try:
        record = await RecordService(db).update_record(
            collection=collection,
            account_id=resolved,
            record_id=request.data.get("id", ""),
            data={k: v for k, v in request.data.items() if k != "id"},
            viewer=await _viewer_context(db, user, resolved),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    if record is None:
        raise HTTPException(status_code=404, detail="record not found")
    return record


@router.post("/collections/{collection_id}/records/delete")
async def api_delete_record(
    http_request: Request,
    collection_id: str,
    request: DeleteRecordRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    collection, account_id, _ = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    resolved = _require_account(account_id)
    try:
        deleted = await RecordService(db).delete_record(
            collection=collection,
            account_id=resolved,
            record_id=request.record_id,
            viewer=await _viewer_context(db, user, resolved),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="record not found")
    return {"deleted": True}


@router.post("/collections/{collection_id}/records/delete_many")
async def api_delete_many_records(
    http_request: Request,
    collection_id: str,
    request: DeleteManyRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    collection, account_id, _ = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    resolved = _require_account(account_id)
    try:
        deleted = await RecordService(db).delete_records(
            collection=collection,
            account_id=resolved,
            record_ids=request.record_ids,
            viewer=await _viewer_context(db, user, resolved),
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return {"deleted": deleted}


@router.post("/collections/{collection_id}/records/export")
async def api_export_records(
    http_request: Request,
    collection_id: str,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, account_id = await _auth_context(http_request, user, db)
    collection, account_id, scoped = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    records = await RecordService(db).export_records(
        collection=collection, account_id=account_id or ""
    )
    return {"count": len(records), "records": records}


@router.post("/collections/{collection_id}/records/aggregate")
async def api_aggregate_records(
    http_request: Request,
    collection_id: str,
    request: AggregateRequest,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    user, account_id = await _auth_context(http_request, user, db)
    collection, account_id, scoped = await _get_readable_collection(
        db, user, account_id, collection_id
    )
    try:
        rows = await RecordService(db).aggregate(
            collection=collection,
            account_id=account_id or "",
            aggregates=request.aggregates,
            filters=request.filters,
            group_by=request.group_by,
            having=request.having,
            scoped=scoped,
        )
    except Exception as exc:
        raise _as_http_error(exc) from exc
    return {"rows": rows}


# ---------------------------------------------------------------------------
# Rules (admin), audit, macros
# ---------------------------------------------------------------------------


class UpdateRulesRequest(BaseModel):
    list_rule: Any | None = None
    view_rule: Any | None = None
    create_rule: Any | None = None
    update_rule: Any | None = None
    delete_rule: Any | None = None
    list_fields: str = "*"
    view_fields: str = "*"
    create_fields: str = "*"
    update_fields: str = "*"


class CreateMacroRequest(BaseModel):
    name: str
    body: str
    description: str | None = None


class MacroNameRequest(BaseModel):
    name: str


class MacroUpdateRequest(BaseModel):
    name: str
    body: str | None = None
    description: str | None = None
    is_active: bool | None = None


class MacroTestRequest(BaseModel):
    name: str
    args: list[Any] = []

class AuditListRequest(BaseModel):
    collection_id: str | None = None
    action: str | None = None
    limit: int = 100
    cursor: str | None = None


@router.post("/collections/{collection_id}/rules/get")
async def api_get_rules(
    collection_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rules = await RuleService(db).get_rules(collection_id)
    return {"rules": rules or {}}


@router.post("/collections/{collection_id}/rules/update")
async def api_update_rules(
    collection_id: str,
    request: UpdateRulesRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    rules = {
        f"{op}_rule": getattr(request, f"{op}_rule")
        for op in ("list", "view", "create", "update", "delete")
    }
    rules.update(
        {
            f"{op}_fields": getattr(request, f"{op}_fields")
            for op in ("list", "view", "create", "update")
        }
    )
    await RuleService(db).upsert_rules(collection_id, rules)
    return {"updated": True}


@router.post("/audit/list")
async def api_audit_list(
    request: AuditListRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    limit = min(max(request.limit, 1), 1000)
    params: list[Any] = [account_id]
    where = ["account_id = $1"]
    if request.collection_id:
        params.append(request.collection_id)
        where.append(f"collection_id = ${len(params)}")
    if request.action:
        params.append(request.action)
        where.append(f"action = ${len(params)}")
    if request.cursor:
        params.append(request.cursor)
        where.append("id > $" + str(len(params)))
    params.append(limit + 1)
    rows = await db.conn.fetch(
        "SELECT id, user_id, action, collection_id, collection_name, "
        "record_id, payload, checksum, created_at FROM audit_log "
        f"WHERE {' AND '.join(where)} ORDER BY id ASC LIMIT ${len(params)}",
        *params,
    )
    has_more = len(rows) > limit
    rows = rows[:limit]
    return {
        "entries": [dict(row) for row in rows],
        "next_cursor": rows[-1]["id"] if has_more and rows else None,
    }


@router.post("/macros/create")
async def api_create_macro(
    request: CreateMacroRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    from ulid import ULID

    name = request.name if request.name.startswith("@") else f"@{request.name}"
    try:
        await db.conn.execute(
            "INSERT INTO sql_macro (id, account_id, name, body, description, "
            "is_active, created_by, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, TRUE, $6, now(), now())",
            str(ULID()),
            account_id,
            name,
            request.body,
            request.description,
            user.id,
        )
    except Exception as exc:  # unique violation etc.
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"created": name}


@router.post("/macros/list")
async def api_list_macros(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT name, body, description, is_active, updated_at FROM sql_macro "
        "WHERE account_id = $1 ORDER BY updated_at DESC",
        account_id,
    )
    return {"macros": [dict(row) for row in rows]}


def _macro_name(name: str) -> str:
    return name if name.startswith("@") else f"@{name}"


@router.post("/macros/get")
async def api_get_macro(
    request: MacroNameRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "SELECT name, body, description, is_active FROM sql_macro "
        "WHERE name = $1 AND account_id = $2",
        _macro_name(request.name),
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="macro not found")
    return {"macro": dict(row)}


@router.post("/macros/update")
async def api_update_macro(
    request: MacroUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    name = _macro_name(request.name)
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
        raise HTTPException(status_code=422, detail="nothing to update")
    params.extend([name, account_id])
    row = await db.conn.fetchrow(
        f"UPDATE sql_macro SET {', '.join(sets)}, updated_at = now() "
        f"WHERE name = ${len(params) - 1} AND account_id = ${len(params)} "
        "RETURNING name",
        *params,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="macro not found")
    return {"updated": row["name"]}


@router.post("/macros/delete")
async def api_delete_macro(
    request: MacroNameRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    row = await db.conn.fetchrow(
        "DELETE FROM sql_macro WHERE name = $1 AND account_id = $2 RETURNING name",
        _macro_name(request.name),
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="macro not found")
    return {"deleted": row["name"]}


@router.post("/macros/test")
async def api_test_macro(
    request: MacroTestRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    name = _macro_name(request.name)
    row = await db.conn.fetchrow(
        "SELECT body FROM sql_macro WHERE name = $1 AND account_id = $2",
        name,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="macro not found")
    context = await _viewer_context(db, user, account_id)
    engine = MacroEngine(db, account_id)
    params: list[Any] = []
    try:
        sql = await engine.compile(name, list(request.args), context, params)
    except MacroError as exc:
        raise HTTPException(status_code=422, detail=f"macro test failed: {exc}") from exc
    return {"sql": sql, "params": [str(p) for p in params]}


@router.post("/accounts/list")
async def api_list_accounts(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """All accounts the caller belongs to (multi-tenant membership)."""
    rows = await db.conn.fetch(
        "SELECT a.id, a.code, a.name, a.is_single_tenant, m.role, m.is_default "
        "FROM user_account_membership m JOIN account a ON a.id = m.account_id "
        "WHERE m.user_id = $1 ORDER BY m.is_default DESC, m.created_at",
        user.id,
    )
    return {"accounts": [dict(row) for row in rows]}


class CreateAccountRequest(BaseModel):
    name: str
    account_code: str | None = None


@router.post("/accounts/create")
async def api_create_account(
    request: CreateAccountRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Create a new account; the caller becomes its admin member."""
    name = request.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="name is required")
    from lycheebase.models import Account, UserAccountMembership
    from lycheebase.services.account_code import AccountCodeGenerator
    from lycheebase.services.tenant import generate_account_code

    if request.account_code:
        code = request.account_code.upper().strip()
        if not AccountCodeGenerator.validate(code):
            raise HTTPException(status_code=422, detail="account_code must be XX#### format")
        existing = await db.conn.fetchrow("SELECT id FROM account WHERE code = $1", code)
        if existing:
            raise HTTPException(status_code=409, detail="account_code already in use")
    else:
        code = await generate_account_code(db)
    account = Account(code=code, name=name, is_single_tenant=False)
    await db.insert([account])
    await db.insert([
        UserAccountMembership(user_id=user.id, account_id=account.id, role="admin", is_default=False)
    ])
    return {"account": {"id": str(account.id), "code": account.code, "name": account.name}}


@router.post("/accounts/switch")
async def api_switch_account(
    request: DeleteIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Make an account the caller's default membership."""
    member = await db.conn.fetchrow(
        "SELECT id FROM user_account_membership WHERE user_id = $1 AND account_id = $2",
        user.id,
        request.id,
    )
    if member is None:
        raise HTTPException(status_code=404, detail="not a member of this account")
    async with db.conn.transaction():
        await db.conn.execute(
            "UPDATE user_account_membership SET is_default = FALSE WHERE user_id = $1",
            user.id,
        )
        await db.conn.execute(
            "UPDATE user_account_membership SET is_default = TRUE WHERE id = $1",
            member["id"],
        )
    return {"switched": request.id}

@router.post("/accounts/delete")
async def api_delete_account(
    request: DeleteIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Delete an account the caller belongs to (and the account entity when it
    has no other members). The caller's default account is protected."""
    member = await db.conn.fetchrow(
        "SELECT id, is_default FROM user_account_membership "
        "WHERE user_id = $1 AND account_id = $2",
        user.id, request.id,
    )
    if member is None:
        raise HTTPException(status_code=404, detail="not a member of this account")
    if member["is_default"]:
        raise HTTPException(status_code=400, detail="cannot delete your default account")
    members = await db.conn.fetchval(
        "SELECT count(*) FROM user_account_membership WHERE account_id = $1",
        request.id,
    )
    await db.conn.execute(
        "DELETE FROM user_account_membership WHERE account_id = $1", request.id
    )
    if members == 1:  # this caller was the only member -> drop the account entity
        await db.conn.execute("DELETE FROM account WHERE id = $1;", request.id)
    return {"deleted": request.id}


@router.post("/users/list")
async def api_list_users(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Account members (for group management and the Users page)."""
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT u.id, u.email, m.role, u.is_verified, u.is_active, u.created_at, u.last_login, "
        "count(k.id)::int AS api_key_count "
        'FROM "user" u '
        "JOIN user_account_membership m ON m.user_id = u.id "
        "LEFT JOIN api_key k ON k.created_by = u.id "
        "WHERE m.account_id = $1 GROUP BY u.id, m.role ORDER BY u.email",
        account_id,
    )
    return {"users": [dict(row) for row in rows]}


class UserCreateRequest(BaseModel):
    email: str
    password: str
    role: str = "user"
    is_active: bool = True


class UserUpdateRequest(BaseModel):
    user_id: str
    email: str | None = None
    role: str | None = None
    is_active: bool | None = None


class UserResetPasswordRequest(BaseModel):
    user_id: str
    password: str


_VALID_ROLES = ("admin", "user", "member")


def _check_role(role: str) -> None:
    if role not in _VALID_ROLES:
        raise HTTPException(status_code=422, detail="role must be admin/user/member")


@router.post("/users/create")
async def api_create_user(
    request: UserCreateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Admin-created account member (email + password + role)."""
    account_id = await _require_admin(db, user)
    email = request.email.strip().lower()
    if len(request.password) < 12:
        raise HTTPException(status_code=422, detail="password must be at least 12 characters")
    _check_role(request.role)
    exists = await db.conn.fetchval('SELECT 1 FROM "user" WHERE email = $1', email)
    if exists:
        raise HTTPException(status_code=409, detail="user with this email already exists")
    from ulid import ULID

    user_id = str(ULID())
    async with db.conn.transaction():
        await db.conn.execute(
            'INSERT INTO "user" (id, email, hashed_password, is_verified, is_admin, is_active, created_at, updated_at) '
            "VALUES ($1, $2, $3, TRUE, FALSE, $4, now(), now())",
            user_id,
            email,
            hash_password(request.password),
            request.is_active,
        )
        await db.conn.execute(
            "INSERT INTO user_account_membership (id, user_id, account_id, role, is_default, created_at) "
            "VALUES ($1, $2, $3, $4, FALSE, now())",
            str(ULID()),
            user_id,
            account_id,
            request.role,
        )
    return {"created": user_id}


@router.post("/users/update")
async def api_update_user(
    request: UserUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Update an account member's email / role / active state (admin only)."""
    account_id = await _require_admin(db, user)
    member = await db.conn.fetchval(
        "SELECT 1 FROM user_account_membership WHERE user_id = $1 AND account_id = $2",
        request.user_id,
        account_id,
    )
    if not member:
        raise HTTPException(status_code=404, detail="user not in account")
    if request.email is not None:
        await db.conn.execute(
            'UPDATE "user" SET email = $1, updated_at = now() WHERE id = $2',
            request.email.strip().lower(),
            request.user_id,
        )
    if request.role is not None:
        _check_role(request.role)
        await db.conn.execute(
            "UPDATE user_account_membership SET role = $1 WHERE user_id = $2 AND account_id = $3",
            request.role,
            request.user_id,
            account_id,
        )
    if request.is_active is not None:
        await db.conn.execute(
            'UPDATE "user" SET is_active = $1, updated_at = now() WHERE id = $2',
            request.is_active,
            request.user_id,
        )
    return {"updated": True}


@router.post("/users/reset_password")
async def api_reset_user_password(
    request: UserResetPasswordRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Admin sets a new password for an account member (admin only)."""
    account_id = await _require_admin(db, user)
    if len(request.password) < 12:
        raise HTTPException(status_code=422, detail="password must be at least 12 characters")
    member = await db.conn.fetchval(
        "SELECT 1 FROM user_account_membership WHERE user_id = $1 AND account_id = $2",
        request.user_id,
        account_id,
    )
    if not member:
        raise HTTPException(status_code=404, detail="user not in account")
    await db.conn.execute(
        'UPDATE "user" SET hashed_password = $1, updated_at = now() WHERE id = $2',
        hash_password(request.password),
        request.user_id,
    )
    return {"updated": True}


class UpdateRoleRequest(BaseModel):
    user_id: str
    role: str


@router.post("/users/update_role")
async def api_update_user_role(
    request: UpdateRoleRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Change an account member's role (admin only)."""
    account_id = await _require_admin(db, user)
    if request.role not in ("admin", "user", "member"):
        raise HTTPException(status_code=422, detail="role must be admin/user/member")
    result = await db.conn.execute(
        "UPDATE user_account_membership SET role = $1 "
        "WHERE user_id = $2 AND account_id = $3",
        request.role,
        request.user_id,
        account_id,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="user not in account")
    return {"updated": True}


# ---------------------------------------------------------------------------
# Roles + Permissions (M5 Roles / Permissions pages)
# ---------------------------------------------------------------------------


class RoleCreateRequest(BaseModel):
    name: str
    description: str | None = None
    permissions: list[str] = PydanticField(default_factory=list)


class RoleUpdateRequest(BaseModel):
    role_id: str
    name: str | None = None
    description: str | None = None
    permissions: list[str] | None = None


class RoleDeleteRequest(BaseModel):
    role_id: str


@router.post("/roles/create")
async def api_create_role(
    request: RoleCreateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    from ulid import ULID

    role_id = str(ULID())
    try:
        await db.conn.execute(
            "INSERT INTO role (id, account_id, name, description, permissions, "
            "created_at, updated_at) VALUES ($1, $2, $3, $4, $5, now(), now())",
            role_id,
            account_id,
            request.name,
            request.description,
            __import__("json").dumps(request.permissions),
        )
    except Exception as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"id": role_id}


@router.post("/roles/list")
async def api_list_roles(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, description, permissions FROM role "
        "WHERE account_id = $1 ORDER BY name",
        account_id,
    )
    roles = []
    for row in rows:
        item = dict(row)
        permissions = item["permissions"]
        if isinstance(permissions, str):
            import json

            try:
                permissions = json.loads(permissions)
            except json.JSONDecodeError:
                permissions = []
        item["permissions"] = permissions or []
        roles.append(item)
    return {"roles": roles}


@router.post("/roles/update")
async def api_update_role(
    request: RoleUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    sets: list[str] = []
    params: list[Any] = []
    if request.name is not None:
        params.append(request.name)
        sets.append(f"name = ${len(params)}")
    if request.description is not None:
        params.append(request.description)
        sets.append(f"description = ${len(params)}")
    if request.permissions is not None:
        params.append(__import__("json").dumps(request.permissions))
        sets.append(f"permissions = ${len(params)}::jsonb")
    if not sets:
        raise HTTPException(status_code=422, detail="nothing to update")
    params.append(request.role_id)
    params.append(account_id)
    result = await db.conn.execute(
        f"UPDATE role SET {', '.join(sets)}, updated_at = now() "
        f"WHERE id = ${len(params) - 1} AND account_id = ${len(params)}",
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="role not found")
    return {"updated": True}


@router.post("/roles/delete")
async def api_delete_role(
    request: RoleDeleteRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    await db.conn.execute(
        "DELETE FROM role WHERE id = $1 AND account_id = $2",
        request.role_id,
        account_id,
    )
    return {"deleted": True}


@router.post("/permissions/list")
async def api_list_permissions(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Global permission registry."""
    rows = await db.conn.fetch(
        "SELECT key, name, description FROM permission ORDER BY key"
    )
    return {"permissions": [dict(row) for row in rows]}


# ---------------------------------------------------------------------------
# Observability (PRD M6: Waymark queue depth + worker status)
# ---------------------------------------------------------------------------


@router.post("/observability")
async def api_observability(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Waymark queue depth, worker health, instance counts (admin)."""
    await _require_admin(db, user)
    # The Waymark bridge creates its runtime tables on first boot; before
    # that (fresh CI DB, no worker yet) report empty instead of 500.
    existing = {
        row["table_name"]
        for row in await db.conn.fetch(
            "SELECT table_name FROM information_schema.tables "
            "WHERE table_schema = 'public'"
        )
    }
    waymark_tables = {
        "queued_instances", "worker_status", "runner_instances",
        "workflow_schedules",
    }
    if not waymark_tables.issubset(existing):
        return {
            "queue_depth": 0,
            "workers": [],
            "instances": 0,
            "instances_by_status": {},
            "schedules": 0,
            "waymark_ready": False,
        }
    queue_depth = await db.conn.fetchval(
        "SELECT count(*) FROM queued_instances"
    )
    workers = [
        dict(row)
        for row in await db.conn.fetch(
            "SELECT pool_id, worker_id, throughput_per_min, total_completed, "
            "median_dequeue_ms, median_handling_ms, dispatch_queue_size, "
            "last_action_at FROM worker_status ORDER BY worker_id"
        )
    ]
    instances = await db.conn.fetchval(
        "SELECT count(*) FROM runner_instances"
    )
    by_status = {
        row["current_status"]: row["n"]
        for row in await db.conn.fetch(
            "SELECT current_status, count(*)::int AS n FROM runner_instances "
            "GROUP BY current_status"
        )
    }
    schedules = await db.conn.fetchval(
        "SELECT count(*) FROM workflow_schedules"
    )
    return {
        "queue_depth": queue_depth or 0,
        "workers": workers,
        "instances_total": instances or 0,
        "instances_by_status": by_status,
        "schedules": schedules or 0,
    }


# ---------------------------------------------------------------------------
# Realtime stream (PRD M7: SSE record events)
# ---------------------------------------------------------------------------


@router.get("/stream")
async def api_realtime_stream(
    http_request: Request,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> StreamingResponse:
    """Server-Sent Events: record create/update/delete for the caller's
    account. Keeps the connection open; sends a comment heartbeat."""
    from lycheebase.services.events import sse_format, subscribe, unsubscribe

    user, key_account_id = await _auth_context(http_request, user, db)
    account_id = key_account_id
    if account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))

    queue = subscribe()

    async def generator():
        try:
            while True:
                try:
                    payload = await asyncio.wait_for(queue.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                if payload.get("account_id") == account_id:
                    yield sse_format(payload)
        finally:
            unsubscribe(queue)

    return StreamingResponse(generator(), media_type="text/event-stream")


# ---------------------------------------------------------------------------
# Files (M6 文件存储; binary in Postgres bytea)
# ---------------------------------------------------------------------------


@router.post("/files/upload")
async def api_upload_file(
    http_request: Request,
    file: UploadFile,
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Upload a file (multipart). Requires JWT auth (API key upload later)."""
    user, key_account_id = await _auth_context(http_request, user, db)
    if key_account_id is None:
        if user is None:
            raise HTTPException(status_code=401, detail="authentication required")
        account_id = _require_account(await _default_account_id(db, user.id))
    else:
        account_id = key_account_id
    from ulid import ULID

    data = await file.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="file exceeds 10MB limit")
    file_id = str(ULID())
    from lycheebase.services import storage

    binary = data if storage.stores_in_db() else None
    if not storage.stores_in_db():
        storage.save(account_id, file_id, data)
    await db.conn.execute(
        "INSERT INTO file (id, account_id, name, mime_type, size, data, "
        "created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, now())",
        file_id,
        account_id,
        file.filename or "unnamed",
        file.content_type,
        len(data),
        binary,
        user.id if user else key_account_id or "",
    )
    return {"id": file_id, "name": file.filename, "size": len(data)}


@router.post("/files/list")
async def api_list_files(
    user: User | None = Depends(peek_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """List uploaded files (metadata only, no binary)."""
    if user is None:
        raise HTTPException(status_code=401, detail="authentication required")
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, mime_type, size, created_at FROM file "
        "WHERE account_id = $1 ORDER BY created_at DESC",
        account_id,
    )
    return {"files": [dict(row) for row in rows]}


@router.post("/files/{file_id}/download")
async def api_download_file(
    file_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> Response:
    """Download a file's binary content."""
    account_id = _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow(
        "SELECT name, mime_type, data FROM file WHERE id = $1 AND account_id = $2",
        file_id,
        account_id,
    )
    if row is None:
        raise HTTPException(status_code=404, detail="file not found")
    from lycheebase.services import storage

    binary = row["data"]
    if not storage.stores_in_db():
        binary = storage.load(account_id, file_id)
        if binary is None:
            raise HTTPException(status_code=404, detail="file data missing on backend")
    return Response(
        content=binary,
        media_type=row["mime_type"] or "application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{row["name"]}"'},
    )


# ---------------------------------------------------------------------------
# Workflows + Configuration (M5 pages)
# ---------------------------------------------------------------------------


@router.post("/workflows/list")
async def api_list_workflows(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """工作流列表：内置 + 用户自定义（含草稿/已发布状态）。ADR-0006。"""
    from lycheebase.services.automation import WORKFLOW_NAMES
    from lycheebase.services.workflow_dag import action_registry

    _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT w.id, w.name, w.description, w.draft_graph, w.published_version "
        "FROM workflow w ORDER BY w.name"
    )
    custom = [
        {
            "id": r["id"],
            "name": r["name"],
            "description": r["description"],
            "has_draft": r["draft_graph"] is not None,
            "published_version": r["published_version"],
            "built_in": False,
        }
        for r in rows
    ]
    built_in = [
        {"id": n, "name": n, "description": None, "has_draft": False,
         "published_version": 0, "built_in": True}
        for n in sorted(WORKFLOW_NAMES)
    ]
    return {"workflows": built_in + custom,
            "actions": action_registry()}


class CreateWorkflowRequest(BaseModel):
    name: str
    description: str | None = None
    graph: dict[str, Any] | None = None


@router.post("/workflows/create")
async def api_create_workflow(
    request: CreateWorkflowRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """创建工作流（可选携带首版图并发布）。ADR-0005/0006。"""
    name = request.name.strip()
    if not re.fullmatch(r"[a-z][a-z0-9_]*", name):
        raise HTTPException(status_code=422, detail="name must match [a-z][a-z0-9_]*")
    _require_account(await _default_account_id(db, user.id))
    from lycheebase.services.automation import WORKFLOW_NAMES
    from lycheebase.services.workflow_dag import action_registry, compile_graph, validate_graph

    if name in WORKFLOW_NAMES:
        raise HTTPException(status_code=409, detail="workflow already registered")
    exists = await db.conn.fetchrow("SELECT id FROM workflow WHERE name = $1", name)
    if exists:
        raise HTTPException(status_code=409, detail="workflow already exists")

    from ulid import ULID

    wid = str(ULID())
    await db.conn.execute(
        "INSERT INTO workflow (id, name, description) VALUES ($1, $2, $3)",
        wid, name, request.description,
    )
    published = 0
    if request.graph:
        errors = validate_graph(request.graph, action_registry())
        if errors:
            raise HTTPException(status_code=422,
                                detail={"errors": errors})
        compiled = compile_graph(name, request.graph, action_registry())
        ver = 1
        await db.conn.execute(
            "INSERT INTO workflow_version (id, workflow_id, version, graph, compiled_source) "
            "VALUES ($1, $2, $3, $4, $5)",
            str(ULID()), wid, ver, __import__("json").dumps(request.graph), compiled,
        )
        await db.conn.execute(
            "UPDATE workflow SET published_version = $2 WHERE id = $1", wid, ver)
        published = ver
    return {"id": wid, "name": name, "published_version": published}


class SaveDraftRequest(BaseModel):
    graph: dict[str, Any]


@router.post("/workflows/{name}/draft")
async def api_save_draft(
    name: str,
    request: SaveDraftRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """保存草稿（校验错误也允许保存——编辑器内迭代）。"""
    _require_account(await _default_account_id(db, user.id))
    row = await db.conn.fetchrow("SELECT id FROM workflow WHERE name = $1", name)
    if row is None:
        raise HTTPException(status_code=404, detail="workflow not found")
    import json as _json

    await db.conn.execute(
        "UPDATE workflow SET draft_graph = $2::jsonb WHERE id = $1",
        row["id"], _json.dumps(request.graph),
    )
    return {"saved": True}


class PublishWorkflowRequest(BaseModel):
    graph: dict[str, Any]


@router.post("/workflows/{name}/publish")
async def api_publish_workflow(
    name: str,
    request: PublishWorkflowRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """校验 + 编译 + 发布新版本（ADR-0006 发布门槛）。失败 422 带定位错误。"""
    _require_account(await _default_account_id(db, user.id))
    from lycheebase.services.workflow_dag import action_registry, compile_graph, validate_graph

    row = await db.conn.fetchrow(
        "SELECT id, published_version FROM workflow WHERE name = $1", name)
    if row is None:
        raise HTTPException(status_code=404, detail="workflow not found")
    errors = validate_graph(request.graph, action_registry())
    if errors:
        raise HTTPException(status_code=422, detail={"errors": errors})
    try:
        compiled = compile_graph(name, request.graph, action_registry())
    except Exception as exc:
        raise HTTPException(status_code=422,
                            detail={"errors": [{"where": "graph", "message": str(exc)}]})
    from ulid import ULID

    ver = row["published_version"] + 1
    await db.conn.execute(
        "INSERT INTO workflow_version (id, workflow_id, version, graph, compiled_source) "
        "VALUES ($1, $2, $3, $4, $5)",
        str(ULID()), row["id"], ver, json.dumps(request.graph), compiled,
    )
    await db.conn.execute(
        "UPDATE workflow SET published_version = $2, draft_graph = NULL WHERE id = $1",
        row["id"], ver,
    )
    return {"version": ver}


@router.post("/workflows/{name}/get")
async def api_get_workflow(
    name: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """工作流详情：描述、草稿图、已发布版本列表。"""
    _require_account(await _default_account_id(db, user.id))
    w = await db.conn.fetchrow(
        "SELECT id, name, description, draft_graph, published_version "
        "FROM workflow WHERE name = $1", name)
    if w is None:
        raise HTTPException(status_code=404, detail="workflow not found")
    versions = await db.conn.fetch(
        "SELECT version, created_at FROM workflow_version "
        "WHERE workflow_id = $1 ORDER BY version DESC", w["id"])
    # 无草稿时回退已发布图（发布后草稿清空是正常态，ADR-0006）
    published_graph = None
    if w["published_version"] > 0:
        pv = await db.conn.fetchrow(
            "SELECT graph FROM workflow_version WHERE workflow_id = $1 AND version = $2",
            w["id"], w["published_version"])
        if pv:
            g = pv["graph"]
            published_graph = json.loads(g) if isinstance(g, str) else g
    return {
        "id": w["id"], "name": w["name"], "description": w["description"],
        "published_version": w["published_version"],
        "draft_graph": (json.loads(w["draft_graph"]) if isinstance(w["draft_graph"], str) else w["draft_graph"]),
        "published_graph": published_graph,
        "versions": [dict(v) for v in versions],
    }


class DeleteWorkflowRequest(BaseModel):
    name: str


@router.post("/workflows/delete")
async def api_delete_workflow(
    request: DeleteWorkflowRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """删除工作流（级联删版本）。ADR-0006：有运行中实例时拒绝。"""
    _require_account(await _default_account_id(db, user.id))
    w = await db.conn.fetchrow("SELECT id FROM workflow WHERE name = $1", request.name)
    if w is None:
        raise HTTPException(status_code=404, detail="workflow not found")
    # 实例表可能尚未创建（waymark 惰性建表）——容错跳过运行检查
    if await db.conn.fetchval("SELECT to_regclass('workflow_instance') IS NOT NULL"):
        has_inst = await db.conn.fetchval(
            "SELECT 1 FROM workflow_instance "
            "WHERE workflow_version_id IN (SELECT id FROM workflow_version WHERE workflow_id = $1) "
            "AND status IN ('pending', 'running') LIMIT 1",
            w["id"],
        )
        if has_inst:
            raise HTTPException(status_code=409, detail="workflow has running instances")
    await db.conn.execute("DELETE FROM workflow WHERE id = $1", w["id"])
    return {"deleted": request.name}


class RunWorkflowRequest(BaseModel):
    inputs: dict[str, Any] = PydanticField(default_factory=dict)


@router.post("/workflows/{name}/run")
async def api_run_workflow(
    name: str,
    request: RunWorkflowRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Run a workflow once with the given inputs (verifies the execution loop)."""
    _require_account(await _default_account_id(db, user.id))
    from lycheebase.services.automation import _workflow_class

    # 用户自定义工作流：惰性从 workflow_def 加载动态类
    from lycheebase.services.automation import _workflow_class, load_user_workflows
    await load_user_workflows(db)

    workflow_cls = _workflow_class(name)
    if workflow_cls is None:
        raise HTTPException(status_code=404, detail=f"unknown workflow {name!r}")
    try:
        result = await workflow_cls().run(**request.inputs)
    except Exception as exc:
        # 失败也落库（failed + error），运行视图据此着色 failed 节点 (ADR-0007 M2)
        import uuid as _uuid
        from datetime import datetime, timezone
        try:
            await db.conn.execute(
                "INSERT INTO runner_instances "
                "(instance_id, entry_node, workflow_name, current_status, created_at, result, error) "
                "VALUES ($1, $2, $3, 'failed', $4, NULL, $5)",
                str(_uuid.uuid4()), str(_uuid.uuid4()), name,
                datetime.now(timezone.utc), str(exc).encode(),
            )
        except Exception:
            pass
        raise HTTPException(status_code=500, detail=f"workflow failed: {exc}") from exc
    # 同步 run 落库实例记录（ADR-0007 里程碑 2 运行视图数据源；
    # waymark 队列 worker 不常驻，异步 requeue 不会产生记录）
    import uuid as _uuid
    from datetime import datetime, timezone
    try:
        import logging
        await db.conn.execute(
            "INSERT INTO runner_instances "
            "(instance_id, entry_node, workflow_name, current_status, created_at, result, error, inputs) "
            "VALUES ($1, $2, $3, 'completed', $4, $5, NULL, $6)",
            str(_uuid.uuid4()), str(_uuid.uuid4()), name,
            datetime.now(timezone.utc), json.dumps(result).encode(),
            json.dumps(request.inputs).encode(),
        )
    except Exception as _exc:
        import logging as _lg
        _lg.getLogger("lycheebase.api").warning("record instance failed: %s", _exc)
    return {"workflow": name, "result": result}


@router.post("/config")
async def api_get_config(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Non-sensitive application configuration (no secrets)."""
    _require_account(await _default_account_id(db, user.id))
    from lycheebase.config import get_config

    config = get_config()
    return {
        "app_name": config.APP_NAME,
        "version": config.APP_VERSION,
        "single_tenant": config.SINGLE_TENANT,
        "package": config.PACKAGE,
        "database_host": config.POSTGRES_HOST,
        "database_port": config.POSTGRES_PORT,
        "database_name": config.POSTGRES_DB,
    }


# ---------------------------------------------------------------------------
# Email Templates (§4.2)
# ---------------------------------------------------------------------------


class EmailTemplateCreateRequest(BaseModel):
    name: str
    subject: str
    body: str


class EmailTemplateUpdateRequest(BaseModel):
    template_id: str
    subject: str | None = None
    body: str | None = None


class EmailTemplateDeleteRequest(BaseModel):
    template_id: str


@router.post("/email_templates/create")
async def api_create_email_template(
    request: EmailTemplateCreateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    from ulid import ULID

    template_id = str(ULID())
    try:
        await db.conn.execute(
            "INSERT INTO email_template (id, account_id, name, subject, body, "
            "created_by, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, $6, now(), now())",
            template_id,
            account_id,
            request.name,
            request.subject,
            request.body,
            user.id,
        )
    except Exception as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"id": template_id}


@router.post("/email_templates/list")
async def api_list_email_templates(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, subject, body FROM email_template "
        "WHERE account_id = $1 ORDER BY name",
        account_id,
    )
    return {"templates": [dict(row) for row in rows]}


@router.post("/email_templates/update")
async def api_update_email_template(
    request: EmailTemplateUpdateRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    sets: list[str] = []
    params: list[Any] = []
    if request.subject is not None:
        params.append(request.subject)
        sets.append(f"subject = ${len(params)}")
    if request.body is not None:
        params.append(request.body)
        sets.append(f"body = ${len(params)}")
    if not sets:
        raise HTTPException(status_code=422, detail="nothing to update")
    params.append(request.template_id)
    params.append(account_id)
    result = await db.conn.execute(
        f"UPDATE email_template SET {', '.join(sets)}, updated_at = now() "
        f"WHERE id = ${len(params) - 1} AND account_id = ${len(params)}",
        *params,
    )
    if "UPDATE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="template not found")
    return {"updated": True}


@router.post("/email_templates/delete")
async def api_delete_email_template(
    request: EmailTemplateDeleteRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    result = await db.conn.execute(
        "DELETE FROM email_template WHERE id = $1 AND account_id = $2",
        request.template_id,
        account_id,
    )
    if "DELETE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="email template not found")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# API Keys (PRD §4.2 / M10: lb_sk_ prefix, SHA-256 at rest)
# ---------------------------------------------------------------------------


class CreateApiKeyRequest(BaseModel):
    name: str
    scopes: list[str] = PydanticField(default_factory=list)
    expires_at: str | None = None


class ApiKeyDeleteRequest(BaseModel):
    key_id: str


def _api_key_prefix() -> str:
    import secrets

    return "lb_sk_" + secrets.token_urlsafe(32)


@router.post("/api_keys/create")
async def api_create_api_key(
    request: CreateApiKeyRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Issue an API key; returns the plaintext once (SHA-256 stored)."""
    account_id = await _require_admin(db, user)
    import hashlib
    import secrets

    from ulid import ULID

    plaintext = _api_key_prefix()
    key_id = str(ULID())
    await db.conn.execute(
        "INSERT INTO api_key (id, account_id, name, key_hash, scopes, "
        "is_revoked, created_by, created_at) "
        "VALUES ($1, $2, $3, $4, $5, FALSE, $6, now())",
        key_id,
        account_id,
        request.name,
        hashlib.sha256(plaintext.encode()).hexdigest(),
        __import__("json").dumps(request.scopes),
        user.id,
    )
    return {"id": key_id, "key": plaintext, "name": request.name}


@router.post("/api_keys/list")
async def api_list_api_keys(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, name, scopes, is_revoked, created_at FROM api_key "
        "WHERE account_id = $1 ORDER BY created_at",
        account_id,
    )
    api_keys = []
    for row in rows:
        item = dict(row)
        scopes = item["scopes"]
        if isinstance(scopes, str):
            import json

            try:
                scopes = json.loads(scopes)
            except json.JSONDecodeError:
                scopes = []
        item["scopes"] = scopes or []
        api_keys.append(item)
    return {"api_keys": api_keys}


@router.post("/api_keys/revoke")
async def api_revoke_api_key(
    request: ApiKeyDeleteRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    await db.conn.execute(
        "UPDATE api_key SET is_revoked = TRUE WHERE id = $1 AND account_id = $2",
        request.key_id,
        account_id,
    )
    return {"revoked": True}


# ---------------------------------------------------------------------------
# Migrations viewer (Iceaxe revision history)
# ---------------------------------------------------------------------------


@router.post("/migrations/list")
async def api_list_migrations(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Migration revisions from the migrations dir + applied status."""
    _require_account(await _default_account_id(db, user.id))
    from pathlib import Path

    rows = await db.conn.fetch("SELECT active_revision FROM migration_info")
    active = [row["active_revision"] for row in rows if row["active_revision"]]
    active_id = active[-1] if active else None
    migrations_dir = (
        Path(__file__).resolve().parents[1] / "migrations"
    )
    entries = []
    if migrations_dir.exists():
        for file in sorted(migrations_dir.glob("rev_*.py")):
            revision = file.stem.removeprefix("rev_")
            entries.append(
                {
                    "file": file.name,
                    "revision": revision,
                    "applied": revision == active_id,
                    "current": revision == active_id,
                }
            )
    return {"active_revision": active_id, "migrations": entries}


# ---------------------------------------------------------------------------
# Group management (组管理, PRD §M4)
# ---------------------------------------------------------------------------


class CreateGroupRequest(BaseModel):
    name: str
    description: str | None = None
    account_id: str | None = None


class GroupMembersRequest(BaseModel):
    user_ids: list[str]
    account_id: str | None = None


class DeleteGroupRequest(BaseModel):
    group_id: str
    account_id: str | None = None


@router.post("/groups/create")
async def api_create_group(
    request: CreateGroupRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin_for(db, user, request.account_id)
    from ulid import ULID

    import re as _re
    if not _re.fullmatch(r"[a-z][a-z0-9_-]{0,62}", request.name):
        raise HTTPException(status_code=422, detail="invalid group name")
    name = request.name
    group_id = str(ULID())
    await db.conn.execute(
        "INSERT INTO user_group (id, account_id, name, description, "
        "created_at, updated_at) VALUES ($1, $2, $3, $4, now(), now())",
        group_id,
        account_id,
        name,
        request.description,
    )
    return {"id": group_id, "name": name}


@router.post("/groups/list")
async def api_list_groups(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT g.id, g.name, g.description, a.name AS account_name, "
        "count(gm.id)::int AS member_count FROM user_group g "
        "JOIN account a ON a.id = g.account_id "
        "LEFT JOIN group_membership gm ON gm.group_id = g.id "
        "GROUP BY g.id, a.name ORDER BY g.name",
    )
    return {"groups": [dict(row) for row in rows]}


@router.post("/groups/{group_id}/members/add")
async def api_add_group_members(
    request: GroupMembersRequest,
    group_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin_for(db, user, request.account_id)
    from ulid import ULID

    group = await db.conn.fetchrow(
        "SELECT id FROM user_group WHERE id = $1 AND account_id = $2",
        group_id,
        account_id,
    )
    if group is None:
        raise HTTPException(status_code=404, detail="group not found")
    for user_id in request.user_ids:
        member = await db.conn.fetchval(
            "SELECT 1 FROM user_account_membership "
            "WHERE user_id = $1 AND account_id = $2",
            user_id,
            account_id,
        )
        if member is None:
            continue  # only account members can be added
        await db.conn.execute(
            "INSERT INTO group_membership (id, user_id, group_id, created_at) "
            "VALUES ($1, $2, $3, now()) ON CONFLICT DO NOTHING",
            str(ULID()),
            user_id,
            group_id,
        )
    return {"added": True}


@router.post("/groups/{group_id}/members/remove")
async def api_remove_group_members(
    request: GroupMembersRequest,
    group_id: str,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin_for(db, user, request.account_id)
    await db.conn.execute(
        "DELETE FROM group_membership WHERE group_id = $1 AND user_id = ANY($2)",
        group_id,
        request.user_ids,
    )
    return {"removed": True}


@router.post("/groups/delete")
async def api_delete_group(
    request: DeleteGroupRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin_for(db, user, request.account_id)
    result = await db.conn.execute(
        "DELETE FROM user_group WHERE id = $1 AND account_id = $2",
        request.group_id,
        account_id,
    )
    if "DELETE 0" in (result or ""):
        raise HTTPException(status_code=404, detail="group not found")
    await db.conn.execute(
        "DELETE FROM group_membership WHERE group_id = $1", request.group_id
    )
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Automation (PRD M4): hooks, custom endpoints, webhooks, schedules
# ---------------------------------------------------------------------------


class CreateHookRequest(BaseModel):
    collection_id: str
    event: str
    workflow: str


class DeleteIdRequest(BaseModel):
    id: str


class CreateEndpointRequest(BaseModel):
    slug: str
    workflow: str
    description: str | None = None


class CreateWebhookRequest(BaseModel):
    url: str
    events: list[str] = PydanticField(default_factory=list)


class CreateScheduleRequest(BaseModel):
    workflow: str
    schedule_name: str
    schedule: str  # cron expression or interval e.g. "0 * * * *"
    inputs: dict[str, Any] | None = None


class ScheduleNameRequest(BaseModel):
    workflow: str
    schedule_name: str


@router.post("/hooks/create")
async def api_create_hook(
    request: CreateHookRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    if request.event not in ("create", "update", "delete"):
        raise HTTPException(status_code=422, detail="event must be create/update/delete")
    from ulid import ULID

    from lycheebase.services.automation import WORKFLOW_NAMES

    if request.workflow not in WORKFLOW_NAMES:
        raise HTTPException(status_code=422, detail=f"unknown workflow {request.workflow!r}")
    hook_id = str(ULID())
    await db.conn.execute(
        "INSERT INTO hook (id, account_id, collection_id, event, workflow, "
        "is_active, created_by, created_at) "
        "VALUES ($1, $2, $3, $4, $5, TRUE, $6, now())",
        hook_id,
        account_id,
        request.collection_id,
        request.event,
        request.workflow,
        user.id,
    )
    return {"id": hook_id}


@router.post("/hooks/list")
async def api_list_hooks(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT h.id, c.name AS collection, h.event, h.workflow, h.is_active "
        "FROM hook h LEFT JOIN collection c ON c.id = h.collection_id "
        "WHERE h.account_id = $1 ORDER BY h.created_at",
        account_id,
    )
    return {"hooks": [dict(row) for row in rows]}


@router.post("/hooks/delete")
async def api_delete_hook(
    request: DeleteIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    await db.conn.execute(
        "DELETE FROM hook WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    return {"deleted": True}


@router.post("/custom_endpoints/create")
async def api_create_endpoint(
    request: CreateEndpointRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    from ulid import ULID

    from lycheebase.services.automation import WORKFLOW_NAMES
    import re as _re
    if request.workflow not in WORKFLOW_NAMES:
        raise HTTPException(status_code=422, detail=f"unknown workflow {request.workflow!r}")
    if not _re.fullmatch(r"[a-z][a-z0-9_-]{0,62}", request.slug):
        raise HTTPException(status_code=422, detail="invalid endpoint slug")
    slug = request.slug
    try:
        await db.conn.execute(
            "INSERT INTO custom_endpoint (id, account_id, slug, workflow, "
            "description, is_active, created_by, created_at) "
            "VALUES ($1, $2, $3, $4, $5, TRUE, $6, now())",
            str(ULID()),
            account_id,
            slug,
            request.workflow,
            request.description,
            user.id,
        )
    except Exception as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return {"slug": slug}


@router.post("/custom_endpoints/list")
async def api_list_endpoints(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT slug, workflow, description, is_active FROM custom_endpoint "
        "WHERE account_id = $1 ORDER BY slug",
        account_id,
    )
    return {"endpoints": [dict(row) for row in rows]}


@router.post("/custom_endpoints/{slug}/dispatch")
async def api_dispatch_endpoint(
    slug: str,
    body: dict[str, Any],
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Public dispatch: runs the mapped workflow with the request body."""
    from lycheebase.services.automation import dispatch_custom_endpoint

    found, workflow, _ = await dispatch_custom_endpoint(db, slug=slug, body=body)
    if not found:
        raise HTTPException(status_code=404, detail="endpoint not found")
    return {"dispatched": workflow}


@router.post("/webhooks/create")
async def api_create_webhook(
    request: CreateWebhookRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    from urllib.parse import urlparse

    if not request.url.startswith("http://") and not request.url.startswith("https://"):
        raise HTTPException(status_code=422, detail="url must be http(s)")
    host = urlparse(request.url).hostname or ""
    if host not in ("localhost", "127.0.0.1", "hooks.example.com"):
        raise HTTPException(status_code=422, detail="webhook host not allowed")
    from ulid import ULID

    webhook_id = str(ULID())
    await db.conn.execute(
        "INSERT INTO webhook (id, account_id, url, events, is_active, "
        "created_by, created_at) VALUES ($1, $2, $3, $4, TRUE, $5, now())",
        webhook_id,
        account_id,
        request.url,
        __import__("json").dumps(request.events),
        user.id,
    )
    return {"id": webhook_id}


@router.post("/webhooks/list")
async def api_list_webhooks(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = _require_account(await _default_account_id(db, user.id))
    rows = await db.conn.fetch(
        "SELECT id, url, events, is_active FROM webhook "
        "WHERE account_id = $1 ORDER BY created_at",
        account_id,
    )
    import json as _json
    hooks = []
    for row in rows:
        item = dict(row)
        if isinstance(item.get("events"), str):
            try:
                item["events"] = _json.loads(item["events"])
            except ValueError:
                item["events"] = []
        hooks.append(item)
    return {"webhooks": hooks}


@router.post("/webhooks/delete")
async def api_delete_webhook(
    request: DeleteIdRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    await db.conn.execute(
        "DELETE FROM webhook WHERE id = $1 AND account_id = $2",
        request.id,
        account_id,
    )
    return {"deleted": True}


@router.post("/webhook_deliveries/list")
async def api_list_webhook_deliveries(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    account_id = await _require_admin(db, user)
    rows = await db.conn.fetch(
        "SELECT id, webhook_id, event, status, response_status, error, created_at "
        "FROM webhook_delivery WHERE account_id = $1 ORDER BY created_at DESC LIMIT 200",
        account_id,
    )
    return {"deliveries": [dict(row) for row in rows]}


@router.post("/schedules/create")
async def api_create_schedule(
    request: CreateScheduleRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """Register a workflow schedule through the Waymark scheduling API."""
    await _require_admin(db, user)
    from lycheebase.services.automation import _workflow_class  # noqa: PLC0415

    workflow_cls = _workflow_class(request.workflow)
    if workflow_cls is None:
        raise HTTPException(status_code=422, detail=f"unknown workflow {request.workflow!r}")
    from waymark import schedule_workflow  # type: ignore[import]

    schedule_id = await schedule_workflow(
        workflow_cls,
        schedule_name=request.schedule_name,
        schedule=request.schedule,
        inputs=request.inputs or {},
    )
    return {"schedule_id": schedule_id}


@router.post("/schedules/list")
async def api_list_schedules(
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    """List registered schedules via the Waymark scheduling API."""
    await _require_admin(db, user)
    from waymark import list_schedules  # type: ignore[import]

    schedules = await list_schedules()
    return {"schedules": [s.__dict__ for s in schedules]}


@router.post("/schedules/pause")
async def api_pause_schedule(
    request: ScheduleNameRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    from waymark import pause_schedule  # type: ignore[import]

    workflow_cls = _workflow_class(request.workflow)
    if workflow_cls is None:
        raise HTTPException(status_code=422, detail="unknown workflow")
    await pause_schedule(workflow_cls, schedule_name=request.schedule_name)
    return {"paused": True}


@router.post("/schedules/delete")
async def api_delete_schedule(
    request: ScheduleNameRequest,
    user: User = Depends(require_valid_user),
    db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
) -> dict[str, Any]:
    await _require_admin(db, user)
    from waymark import delete_schedule  # type: ignore[import]

    workflow_cls = _workflow_class(request.workflow)
    if workflow_cls is None:
        raise HTTPException(status_code=422, detail="unknown workflow")
    await delete_schedule(workflow_cls, schedule_name=request.schedule_name)
    return {"deleted": True}


def register_api_routes(app: Any) -> None:
    """Mount the headless API router on the FastAPI app."""
    app.include_router(router)
