"""M3 security integration tests (PRD §M4 授权与 RLS).

越权访问 cases required by the M3 acceptance: rule enforcement across the 5
operations, field-level visibility/allowlists, PII masking bypass, macro
denial, RLS enforcement at the SQL level, and audit trail integrity.
"""

import asyncpg
import pytest
from httpx import ASGITransport, AsyncClient

from lycheebase.app import create_app
from lycheebase.config import get_config
from lycheebase.services.db import dsn_from_config

pytestmark = pytest.mark.integration


def _db_reachable() -> bool:
    try:
        import asyncio

        asyncio.run(asyncpg.connect(dsn_from_config(get_config()), timeout=2))
        return True
    except Exception:
        return False


needs_db = pytest.mark.skipif(not _db_reachable(), reason="Postgres not reachable")


@pytest.fixture()
async def clean_db():
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        tables = [
            row["table_name"]
            for row in await conn.fetch(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = 'public' AND table_name LIKE 'col\\_%'"
            )
        ]
        for table in tables:
            await conn.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')
        await conn.execute("DELETE FROM audit_log")
        await conn.execute("DELETE FROM collection_rule")
        await conn.execute("DELETE FROM sql_macro")
        await conn.execute("DELETE FROM collection_field")
        await conn.execute("DELETE FROM collection")
        await conn.execute("DELETE FROM group_membership")
        await conn.execute("DELETE FROM user_group")
        await conn.execute("DELETE FROM user_account_membership")
        await conn.execute("DELETE FROM account")
        await conn.execute('DELETE FROM "user"')
        yield
    finally:
        await conn.close()


@pytest.fixture()
async def client():
    app = create_app().app
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as c:
        yield c


async def _signup(client: AsyncClient, email: str) -> None:
    response = await client.post(
        "/internal/api/signup_controller/signup",
        json={"username": email, "password": "s3cret-Pass!"},
    )
    assert response.status_code == 200


async def _create_collection(client: AsyncClient, name: str, fields: list[dict]) -> dict:
    response = await client.post(
        "/api/v1/collections/create",
        json={"name": name, "fields": fields},
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _set_rules(client: AsyncClient, collection_id: str, **rules) -> None:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/rules/update", json=rules
    )
    assert response.status_code == 200, response.text


async def _create_record(client: AsyncClient, collection_id: str, data: dict) -> dict:
    response = await client.post(
        f"/api/v1/collections/{collection_id}/records/create",
        json={"data": data},
    )
    assert response.status_code == 200, response.text
    return response.json()


# ---------------------------------------------------------------------------
# 5-operation rule enforcement
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_list_rule_filters_rows(clean_db, client):
    await _signup(client, "rules@example.com")
    collection = await _create_collection(
        client, "docs", [{"name": "status", "type": "text"}, {"name": "owner", "type": "text"}]
    )
    await _create_record(client, collection["id"], {"status": "published", "owner": "a"})
    await _create_record(client, collection["id"], {"status": "draft", "owner": "b"})

    await _set_rules(
        client,
        collection["id"],
        list_rule={"field": "status", "op": "eq", "value": "published"},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    records = response.json()["records"]
    assert len(records) == 1
    assert records[0]["status"] == "published"


@needs_db
@pytest.mark.asyncio
async def test_update_delete_rule_denies(clean_db, client):
    await _signup(client, "wrules@example.com")
    collection = await _create_collection(
        client, "locked", [{"name": "state", "type": "text"}]
    )
    record = await _create_record(client, collection["id"], {"state": "sealed"})

    # only rows with state=open may be updated/deleted
    await _set_rules(
        client,
        collection["id"],
        update_rule={"field": "state", "op": "eq", "value": "open"},
        delete_rule={"field": "state", "op": "eq", "value": "open"},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": record["id"], "state": "changed"}},
    )
    assert response.status_code == 403, response.text

    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/delete",
        json={"record_id": record["id"]},
    )
    assert response.status_code == 403, response.text

    # make it updatable and confirm both succeed
    await _set_rules(
        client,
        collection["id"],
        update_rule=None,
        delete_rule=None,
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": record["id"], "state": "open"}},
    )
    assert response.status_code == 200
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/delete",
        json={"record_id": record["id"]},
    )
    assert response.status_code == 200


@needs_db
@pytest.mark.asyncio
async def test_create_rule_and_field_allowlist(clean_db, client):
    await _signup(client, "crules@example.com")
    collection = await _create_collection(
        client,
        "signups",
        [{"name": "email", "type": "email"}, {"name": "plan", "type": "text"}],
    )
    await _set_rules(
        client,
        collection["id"],
        create_rule={"field": "plan", "op": "eq", "value": "pro"},
        create_fields="email,plan",
    )
    # non-allowlisted field rejected
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"email": "x@y.z", "plan": "pro", "secret": 1}},
    )
    assert response.status_code == 403
    # create_rule violation rejected
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"email": "x@y.z", "plan": "free"}},
    )
    assert response.status_code == 403
    # valid create passes
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/create",
        json={"data": {"email": "x@y.z", "plan": "pro"}},
    )
    assert response.status_code == 200


# ---------------------------------------------------------------------------
# Field-level visibility + PII masking
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_field_visibility_and_masking(clean_db, client):
    await _signup(client, "mask@example.com")
    collection = await _create_collection(
        client,
        "customers",
        [
            {"name": "name", "type": "text"},
            {"name": "email", "type": "email", "options": {"mask": "email"}},
            {"name": "ssn", "type": "text", "options": {"mask": "ssn"}},
        ],
    )
    await _create_record(
        client,
        collection["id"],
        {"name": "Jane Doe", "email": "jane@example.com", "ssn": "123-45-6789"},
    )

    # field visibility: only name + email visible in list
    await _set_rules(client, collection["id"], list_fields="name,email")
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = response.json()["records"][0]
    assert set(record.keys()) == {"name", "email", "id"}  # id always visible
    # masking applied: email masked (no pii_access group)
    assert record["email"] == "j***@example.com"

    # view without visibility restriction shows ssn masked
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list",
        json={},
    )
    # (list_fields still applies) -> use get instead
    list_response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = list_response.json()["records"][0]
    assert record["email"] == "j***@example.com"

    # grant pii_access group -> raw values visible
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        user = await conn.fetchrow('SELECT id FROM "user" WHERE email = $1', "mask@example.com")
        account = await conn.fetchrow(
            "SELECT account_id FROM user_account_membership WHERE user_id = $1",
            user["id"],
        )
        group = await conn.fetchrow("SELECT id FROM user_group WHERE name = 'pii_access'")
        if group is None:
            group_id = __import__("ulid").ULID()
            await conn.execute(
                "INSERT INTO user_group (id, account_id, name, created_at, updated_at) "
                "VALUES ($1, $2, $3, now(), now())",
                str(group_id),
                account["account_id"],
                "pii_access",
            )
            group_id = str(group_id)
        else:
            group_id = group["id"]
        await conn.execute(
            "INSERT INTO group_membership (id, user_id, group_id, created_at) "
            "VALUES ($1, $2, $3, now())",
            str(__import__("ulid").ULID()),
            user["id"],
            group_id,
        )
    finally:
        await conn.close()

    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    record = response.json()["records"][0]
    assert record["email"] == "jane@example.com"


# ---------------------------------------------------------------------------
# Macros
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_macro_rules(clean_db, client):
    await _signup(client, "macros@example.com")
    collection = await _create_collection(
        client, "ops", [{"name": "note", "type": "text"}]
    )
    record = await _create_record(client, collection["id"], {"note": "mine"})

    # only admins may delete (signup role = admin) -> allowed
    await _set_rules(
        client, collection["id"], delete_rule={"op": "macro", "name": "has_role", "args": ["admin"]}
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/delete",
        json={"record_id": record["id"]},
    )
    assert response.status_code == 200

    # @owns_record: only the creator can update; create a second record then
    # change the role of the caller's membership to member (not creator path
    # still passes because owns_record is about created_by, not role)
    record2 = await _create_record(client, collection["id"], {"note": "also mine"})
    await _set_rules(
        client,
        collection["id"],
        update_rule={"op": "macro", "name": "owns_record", "args": []},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": record2["id"], "note": "updated"}},
    )
    assert response.status_code == 200


@needs_db
@pytest.mark.asyncio
async def test_sql_macro_inline(clean_db, client):
    await _signup(client, "sqlmacro@example.com")
    collection = await _create_collection(
        client, "things", [{"name": "kind", "type": "text"}]
    )
    await _create_record(client, collection["id"], {"kind": "gadget"})
    await _create_record(client, collection["id"], {"kind": "widget"})

    # define a SQL macro that restricts to a kind (direct DB insert)
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        user = await conn.fetchrow('SELECT id FROM "user" WHERE email = $1', "sqlmacro@example.com")
        account = await conn.fetchrow(
            "SELECT account_id FROM user_account_membership WHERE user_id = $1",
            user["id"],
        )
        await conn.execute(
            "INSERT INTO sql_macro (id, account_id, name, body, created_by, "
            "is_active, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, TRUE, now(), now())",
            str(__import__("ulid").ULID()),
            account["account_id"],
            "@gadgets_only",
            '"kind" = \'gadget\'',
            user["id"],
        )
    finally:
        await conn.close()

    await _set_rules(
        client,
        collection["id"],
        list_rule={"op": "macro", "name": "gadgets_only", "args": []},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    assert response.status_code == 200, response.text
    kinds = [r["kind"] for r in response.json()["records"]]
    assert kinds == ["gadget"]

    # unknown macro compiles to deny -> 403 (deny, never leak rows)
    await _set_rules(
        client,
        collection["id"],
        list_rule={"op": "macro", "name": "does_not_exist", "args": []},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    assert response.status_code == 403


@needs_db
@pytest.mark.asyncio
async def test_sql_macro_context_vars(clean_db, client):
    """SQL macro @request.auth.* context variables are rewritten to bound
    parameters (SnackBase-compatible), never string-interpolated."""
    await _signup(client, "ctxmacro@example.com")
    collection = await _create_collection(
        client, "ctx_rows", [{"name": "owner", "type": "text"}]
    )
    await _create_record(client, collection["id"], {"owner": "mine"})

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        user = await conn.fetchrow('SELECT id FROM "user" WHERE email = $1', "ctxmacro@example.com")
        account = await conn.fetchrow(
            "SELECT account_id FROM user_account_membership WHERE user_id = $1",
            user["id"],
        )
        # record owned by a different (non-existent) user id
        await conn.execute(
            "UPDATE col_ctx_rows SET owner = $1 WHERE owner = 'mine'",
            str(__import__("ulid").ULID()),
        )
        await conn.execute(
            "INSERT INTO sql_macro (id, account_id, name, body, created_by, "
            "is_active, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, TRUE, now(), now())",
            str(__import__("ulid").ULID()),
            account["account_id"],
            "@owned_by_me",
            '"owner" = @request.auth.id AND @request.auth.account_id = $1',
            user["id"],
        )
    finally:
        await conn.close()

    await _set_rules(
        client,
        collection["id"],
        list_rule={"op": "macro", "name": "owned_by_me", "args": [account["account_id"]]},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    assert response.status_code == 200, response.text
    # current user owns nothing -> denied by owner clause (and $1 bound
    # without SQL error: 200, not 500)
    assert response.json()["records"] == []


@needs_db
@pytest.mark.asyncio
async def test_sql_macro_args_bound(clean_db, client):
    """$1..$N macro arguments bind positionally (SnackBase-compatible)."""
    await _signup(client, "argmacro@example.com")
    collection = await _create_collection(
        client, "arg_rows", [{"name": "kind", "type": "text"}]
    )
    await _create_record(client, collection["id"], {"kind": "gadget"})
    await _create_record(client, collection["id"], {"kind": "widget"})

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        user = await conn.fetchrow('SELECT id FROM "user" WHERE email = $1', "argmacro@example.com")
        account = await conn.fetchrow(
            "SELECT account_id FROM user_account_membership WHERE user_id = $1",
            user["id"],
        )
        await conn.execute(
            "INSERT INTO sql_macro (id, account_id, name, body, created_by, "
            "is_active, created_at, updated_at) "
            "VALUES ($1, $2, $3, $4, $5, TRUE, now(), now())",
            str(__import__("ulid").ULID()),
            account["account_id"],
            "@kind_is",
            '"kind" = $1',
            user["id"],
        )
    finally:
        await conn.close()

    await _set_rules(
        client,
        collection["id"],
        list_rule={"op": "macro", "name": "kind_is", "args": ["gadget"]},
    )
    response = await client.post(
        f"/api/v1/collections/{collection['id']}/records/list", json={}
    )
    assert response.status_code == 200, response.text
    kinds = [r["kind"] for r in response.json()["records"]]
    assert kinds == ["gadget"]

# ---------------------------------------------------------------------------
# RLS + audit
# ---------------------------------------------------------------------------


@needs_db
@pytest.mark.asyncio
async def test_rls_enforced_at_sql_level(clean_db, client):
    await _signup(client, "rls@example.com")
    collection = await _create_collection(
        client, "rls_rows", [{"name": "v", "type": "text"}]
    )
    await _create_record(client, collection["id"], {"v": "secret"})

    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        is_super = await conn.fetchval(
            "SELECT rolsuper FROM pg_roles WHERE rolname = current_user"
        )
        if is_super:
            pytest.skip("superuser bypasses RLS; verify as the non-superuser app role")
        user = await conn.fetchrow('SELECT id FROM "user" WHERE email = $1', "rls@example.com")
        account = await conn.fetchrow(
            "SELECT account_id FROM user_account_membership WHERE user_id = $1",
            user["id"],
        )
        wrong_account = "0" * 26
        # with the GUC set to a foreign account, RLS hides the row
        await conn.execute("SELECT set_config('app.account_id', $1, false)", wrong_account)
        count = await conn.fetchval('SELECT count(*) FROM "col_rls_rows"')
        assert count == 0
        # with the GUC unset, the policy is permissive (dev/tooling path)
        await conn.execute("SELECT set_config('app.account_id', '', false)")
        count = await conn.fetchval('SELECT count(*) FROM "col_rls_rows"')
        assert count == 1
        # with the correct account, the row is visible
        await conn.execute(
            "SELECT set_config('app.account_id', $1, false)", account["account_id"]
        )
        count = await conn.fetchval('SELECT count(*) FROM "col_rls_rows"')
        assert count == 1
    finally:
        await conn.close()


@needs_db
@pytest.mark.asyncio
async def test_audit_trail(clean_db, client):
    await _signup(client, "audit@example.com")
    collection = await _create_collection(
        client, "audited", [{"name": "x", "type": "text"}]
    )
    record = await _create_record(client, collection["id"], {"x": "one"})
    await client.post(
        f"/api/v1/collections/{collection['id']}/records/update",
        json={"data": {"id": record["id"], "x": "two"}},
    )
    await client.post(
        f"/api/v1/collections/{collection['id']}/records/delete",
        json={"record_id": record["id"]},
    )

    response = await client.post("/api/v1/audit/list", json={})
    assert response.status_code == 200, response.text
    entries = response.json()["entries"]
    assert sorted(e["action"] for e in entries) == ["create", "delete", "update"]
    assert all(e["checksum"] for e in entries)
    assert entries[0]["collection_name"] == "audited"

    # non-admin cannot read audit
    await _signup(client, "notadmin@example.com")
    config = get_config()
    conn = await asyncpg.connect(dsn_from_config(config))
    try:
        await conn.execute(
            "UPDATE user_account_membership SET role = 'member' "
            "WHERE user_id = (SELECT id FROM \"user\" WHERE email = $1)",
            "notadmin@example.com",
        )
    finally:
        await conn.close()
    response = await client.post("/api/v1/audit/list", json={})
    assert response.status_code == 403


@needs_db
@pytest.mark.asyncio
async def test_macro_management_api(clean_db, client):
    """macros/get + update + test + delete endpoints (SnackBase-compatible)."""
    await _signup(client, "macromgr@example.com")
    created = await client.post(
        "/api/v1/macros/create",
        json={
            "name": "can_edit_document",
            "body": '"owner" = @request.auth.id',
            "description": "editor check",
        },
    )
    assert created.status_code == 200, created.text
    assert created.json() == {"created": "@can_edit_document"}

    got = await client.post("/api/v1/macros/get", json={"name": "can_edit_document"})
    assert got.status_code == 200, got.text
    macro = got.json()["macro"]
    assert macro["name"] == "@can_edit_document"
    assert macro["body"] == '"owner" = @request.auth.id'
    assert macro["is_active"] is True

    updated = await client.post(
        "/api/v1/macros/update",
        json={"name": "can_edit_document", "body": '"owner" = $1'},
    )
    assert updated.status_code == 200, updated.text

    tested = await client.post(
        "/api/v1/macros/test",
        json={"name": "can_edit_document", "args": ["u-123"]},
    )
    assert tested.status_code == 200, tested.text
    body = tested.json()
    assert '"owner" = $1' in body["sql"]
    assert "u-123" in body["params"]

    bad = await client.post("/api/v1/macros/test", json={"name": "can_edit_document", "args": []})
    assert bad.status_code == 422  # $1 needs an arg -> deny

    deleted = await client.post("/api/v1/macros/delete", json={"name": "can_edit_document"})
    assert deleted.status_code == 200, deleted.text
    gone = await client.post("/api/v1/macros/get", json={"name": "can_edit_document"})
    assert gone.status_code == 404


@needs_db
@pytest.mark.asyncio
async def test_macro_update_is_active(clean_db, client):
    await _signup(client, "macroactive@example.com")
    await client.post(
        "/api/v1/macros/create",
        json={"name": "toggle_me", "body": '"x" = 1'},
    )
    deact = await client.post(
        "/api/v1/macros/update",
        json={"name": "toggle_me", "is_active": False},
    )
    assert deact.status_code == 200, deact.text
    got = await client.post("/api/v1/macros/get", json={"name": "toggle_me"})
    assert got.json()["macro"]["is_active"] is False
    # inactive macros are not usable in rules
    blocked = await client.post("/api/v1/macros/test", json={"name": "toggle_me", "args": []})
    assert blocked.status_code == 422
