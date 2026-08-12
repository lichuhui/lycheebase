"""PII masking + SQL macro compilation — unit tests (PRD M3/M4).

Masking is pure string transforms; the five built-in macros compile to
parameterized SQL fragments without touching the DB (only custom
``sql_macro`` rows do), so both suites are DB-free.
"""

import pytest

from lycheebase.services.macros import MacroContext, MacroEngine
from lycheebase.services.masking import (
    PII_ACCESS_GROUP,
    mask_full,
    mask_name,
    mask_phone,
    mask_ssn,
    mask_value,
    should_mask,
)


# ---------------------------------------------------------------------------
# Masking
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "value,expected",
    [
        ("john@example.com", "j***@example.com"),
        ("a@b.io", "a***@b.io"),
        ("no-at-sign", "no-at-sign"),
        ("", ""),
    ],
)
def test_mask_email(value, expected):
    from lycheebase.services.masking import mask_email

    assert mask_email(value) == expected


@pytest.mark.parametrize(
    "value,expected",
    [
        ("123-45-6789", "***-**-****"),
        ("123456789", "***-**-****"),
        ("abc123", "abc***"),
        ("", ""),
    ],
)
def test_mask_ssn(value, expected):
    assert mask_ssn(value) == expected


@pytest.mark.parametrize(
    "value,expected",
    [
        ("+1-555-123-4567", "+1-***-***-4567"),
        ("555-1234", "***-***-1234"),
        ("123", "***"),
        ("", ""),
    ],
)
def test_mask_phone(value, expected):
    assert mask_phone(value) == expected


@pytest.mark.parametrize(
    "value,expected",
    [("Jane Doe", "J*** D***"), ("Solo", "S***"), ("", "")],
)
def test_mask_name(value, expected):
    assert mask_name(value) == expected


@pytest.mark.parametrize("value", ["secret", "12345", "a", ""])
def test_mask_full(value, expected=None):
    assert mask_full(value) == "*" * len(value)


@pytest.mark.parametrize(
    "mask_type,value,expected",
    [
        ("email", "bob@corp.com", "b***@corp.com"),
        ("ssn", "123-45-6789", "***-**-****"),
        ("phone", "+44-20-7946-0958", "+44-***-***-0958"),
        ("name", "Ada Lovelace", "A*** L***"),
        ("full", "token-abc", "*********"),
        ("custom", "token-abc", "*********"),
        ("unknown", "keep-me", "keep-me"),  # unknown mask type passes through
        (None, "keep-me", "keep-me"),
    ],
)
def test_mask_value_dispatch(mask_type, value, expected):
    assert mask_value(value, mask_type) == expected


def test_mask_value_none_passthrough():
    assert mask_value(None, "email") is None


def test_should_mask_groups():
    assert should_mask([]) is True
    assert should_mask(["devs"]) is True
    assert should_mask([PII_ACCESS_GROUP]) is False


# ---------------------------------------------------------------------------
# Macro compilation (SQL fragment generation, no DB)
# ---------------------------------------------------------------------------


async def _compile(name: str, args: list, context: MacroContext) -> str:
    engine = MacroEngine()
    return await engine.compile(name, args, context, [])


def _authed() -> MacroContext:
    return MacroContext(user_id="u1", account_id="acc1", groups=["devs"])


@pytest.mark.asyncio
async def test_has_role_compiles_to_membership_exists():
    sql = await _compile("@has_role", ["admin"], _authed())
    assert "user_account_membership" in sql
    assert "role" in sql
    assert "EXISTS" in sql


@pytest.mark.asyncio
async def test_has_role_denies_unauthenticated():
    from lycheebase.services.macros import MacroError

    with pytest.raises(MacroError):
        await _compile("@has_role", ["admin"], MacroContext())


@pytest.mark.asyncio
async def test_owns_record_binds_created_by():
    sql = await _compile("@owns_record", [], _authed())
    assert '"created_by" = $1' in sql
    # alias
    sql2 = await _compile("@is_creator", [], _authed())
    assert '"created_by" = $1' in sql2


@pytest.mark.asyncio
async def test_owns_record_denies_unauthenticated():
    from lycheebase.services.macros import MacroError

    with pytest.raises(MacroError):
        await _compile("@owns_record", [], MacroContext())


@pytest.mark.asyncio
async def test_has_group_compiles():
    sql = await _compile("@has_group", ["devs"], _authed())
    assert "group_membership" in sql
    assert "user_group" in sql
    assert "g.name" in sql


@pytest.mark.asyncio
async def test_has_group_denies_without_account():
    from lycheebase.services.macros import MacroError

    ctx = MacroContext(user_id="u1")  # no account
    with pytest.raises(MacroError):
        await _compile("@has_group", ["devs"], ctx)


@pytest.mark.asyncio
async def test_has_permission_compiles():
    sql = await _compile("@has_permission", ["files.read"], _authed())
    assert "role" in sql
    assert "permissions" in sql
    assert "= ANY(r.permissions)" in sql


@pytest.mark.asyncio
async def test_in_time_range_compiles_hour_window():
    # SnackBase-compatible: current UTC hour within [start, end)
    sql = await _compile("@in_time_range", ["9", "18"], _authed())
    assert "EXTRACT(hour FROM now()) >= $1" in sql
    assert "EXTRACT(hour FROM now()) < $2" in sql


@pytest.mark.asyncio
async def test_in_time_range_denies_bad_args():
    from lycheebase.services.macros import MacroError

    with pytest.raises(MacroError):
        await _compile("@in_time_range", ["updated_at"], _authed())


@pytest.mark.asyncio
async def test_in_time_range_denies_invalid_bounds():
    from lycheebase.services.macros import MacroError

    with pytest.raises(MacroError):
        await _compile("@in_time_range", ["18", "9"], _authed())  # start >= end
    with pytest.raises(MacroError):
        await _compile("@in_time_range", ["-1", "9"], _authed())


@pytest.mark.asyncio
async def test_has_permission_two_args_snackbase_form():
    # @has_permission(action, collection) -> "collection.action"
    sql = await _compile("@has_permission", ["read", "files"], _authed())
    assert "= ANY(r.permissions)" in sql
    assert "$3" in sql  # the "files.read" permission value is bound

@pytest.mark.asyncio
async def test_unknown_macro_raises():
    from lycheebase.services.macros import MacroError

    with pytest.raises(MacroError):
        await _compile("@nosuch", [], _authed())
