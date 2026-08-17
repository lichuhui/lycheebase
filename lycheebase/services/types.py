"""Field type registry for dynamic collections (PRD §4.4).

Each entry maps a LycheeBase field type to: the Postgres column type, an
optional parameter cast (used when asyncpg cannot encode the value natively —
forces the param to ``text`` and lets Postgres coerce), and an optional Python
validator that normalizes/validates write values.

The registry is the single source of truth for the Schema engine (DDL), the
record service (write validation) and the query engine (operator dispatch).
"""

import ipaddress
import json
import re
from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any, Callable
from uuid import UUID

from ulid import ULID

# ---------------------------------------------------------------------------
# Validators
# ---------------------------------------------------------------------------


def _number(value: Any) -> float:
    if isinstance(value, bool):
        raise ValueError("number must be numeric")
    try:
        return float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"invalid number: {value!r}") from exc


def _boolean(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str) and value.strip().lower() in ("true", "false"):
        return value.strip().lower() == "true"
    raise ValueError(f"invalid boolean: {value!r}")


def _datetime(value: Any) -> datetime:
    if isinstance(value, datetime):
        dt = value
    elif isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError(f"invalid datetime: {value!r}") from exc
    else:
        raise ValueError(f"invalid datetime: {value!r}")
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _date(value: Any) -> date:
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError as exc:
            raise ValueError(f"invalid date: {value!r}") from exc
    raise ValueError(f"invalid date: {value!r}")


_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _email(value: Any) -> str:
    if isinstance(value, str) and _EMAIL_RE.match(value):
        return value
    raise ValueError(f"invalid email: {value!r}")


_URL_RE = re.compile(r"^https?://\S+$")


def _url(value: Any) -> str:
    if isinstance(value, str) and _URL_RE.match(value):
        return value
    raise ValueError(f"invalid url: {value!r}")


def _inet(value: Any) -> str:
    try:
        return str(ipaddress.ip_address(str(value)))
    except ValueError as exc:
        raise ValueError(f"invalid inet address: {value!r}") from exc


def _cidr(value: Any) -> str:
    try:
        return str(ipaddress.ip_network(str(value), strict=True))
    except ValueError as exc:
        raise ValueError(f"invalid cidr block: {value!r}") from exc


_MAC_RE = re.compile(r"^([0-9a-fA-F]{2}[:-]){7}[0-9a-fA-F]{2}$|^([0-9a-fA-F]{2}[:-]){5}[0-9a-fA-F]{2}$")


def _macaddr(value: Any) -> str:
    if isinstance(value, str) and _MAC_RE.match(value):
        return value
    raise ValueError(f"invalid mac address: {value!r}")


def _uuid(value: Any) -> str:
    try:
        return str(UUID(str(value)))
    except (ValueError, AttributeError) as exc:
        raise ValueError(f"invalid uuid: {value!r}") from exc


_ULID_RE = re.compile(r"^[0-9A-HJKMNP-TV-Z]{26}$")


def _reference(value: Any) -> str:
    """Reference values are 26-char ULID strings (target record ids).

    多对多（relation=many_to_many）：接受 ULID 列表 → JSON 数组字符串；
    存储层在 create/update 时拦截多对多字段转写 reference_link 中间表。
    """
    if isinstance(value, list):
        if not value:
            return "[]"
        for v in value:
            if not (isinstance(v, str) and _ULID_RE.match(v.upper())):
                raise ValueError(f"invalid reference id in list: {v!r}")
        return json.dumps([v.upper() for v in value])
    if isinstance(value, str) and _ULID_RE.match(value.upper()):
        return value.upper()
    raise ValueError(f"invalid reference (expected 26-char ULID): {value!r}")


def _json_value(value: Any) -> str:
    if isinstance(value, (dict, list)):
        return json.dumps(value)
    raise ValueError(f"invalid json value: {value!r}")


def _file(value: Any) -> str:
    if isinstance(value, dict) and isinstance(value.get("name"), str):
        return json.dumps(value)
    raise ValueError(f"invalid file metadata (dict with 'name' required): {value!r}")


def _int(value: Any) -> int:
    if isinstance(value, bool):
        raise ValueError(f"invalid integer: {value!r}")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    raise ValueError(f"invalid integer: {value!r}")


def _array(elem: Callable[[Any], Any]) -> Callable[[Any], str]:
    """Validate a Python list into a Postgres array literal, e.g. "{1,2,3}" / "{\"a\",\"b\"}".

    Accepts a list/tuple, or a JSON array string like '[1,2,3]'. Elements are
    validated by elem(); strings are double-quoted with escapes so commas,
    quotes and braces survive the literal.
    """

    def validate(value: Any) -> str:
        if isinstance(value, str):
            try:
                parsed = json.loads(value)
            except Exception as exc:
                raise ValueError(f"invalid array: {value!r}") from exc
            if not isinstance(parsed, list):
                raise ValueError(f"invalid array: {value!r}")
            value = parsed
        if not isinstance(value, (list, tuple)):
            raise ValueError(f"invalid array: {value!r}")
        items: list[str] = []
        for v in value:
            nv = elem(v)
            if isinstance(nv, bool):
                items.append("true" if nv else "false")
            elif isinstance(nv, (int, float)):
                items.append(str(nv))
            else:
                s = str(nv)
                items.append('"' + s.replace("\\", "\\\\").replace('"', '\\"') + '"')
        return "{" + ",".join(items) + "}"

    return validate


def _string(value: Any) -> str:
    if isinstance(value, str):
        return value
    raise ValueError(f"invalid string: {value!r}")


# ---------------------------------------------------------------------------
# Type registry
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FieldTypeDef:
    sql: str  # Postgres column type
    cast: str = ""  # optional param cast, e.g. "::text::money"
    validate: Callable[[Any], Any] | None = None


def _cast(sql_type: str) -> str:
    """Force a param through text so asyncpg never needs an exotic codec."""
    return f"::text::{sql_type}"


FIELD_TYPES: dict[str, FieldTypeDef] = {
    # SnackBase originals
    "text": FieldTypeDef("TEXT", validate=_string),
    "varchar": FieldTypeDef("VARCHAR(255)", validate=_string),  # length via options.max_length
    "number": FieldTypeDef("DOUBLE PRECISION", validate=_number),
    "boolean": FieldTypeDef("BOOLEAN", validate=_boolean),
    "datetime": FieldTypeDef("TIMESTAMP WITH TIME ZONE", validate=_datetime),
    "date": FieldTypeDef("DATE", validate=_date),
    "email": FieldTypeDef("TEXT", validate=_email),
    "url": FieldTypeDef("TEXT", validate=_url),
    "json": FieldTypeDef("JSON", validate=_json_value),
    "reference": FieldTypeDef("TEXT", validate=_reference),
    "file": FieldTypeDef("JSONB", validate=_file),
    # PostgreSQL native additions (PRD §4.4)
    "jsonb": FieldTypeDef("JSONB", validate=_json_value),
    "inet": FieldTypeDef("INET", cast=_cast("inet"), validate=_inet),
    "cidr": FieldTypeDef("CIDR", cast=_cast("cidr"), validate=_cidr),
    "macaddr": FieldTypeDef("MACADDR", cast=_cast("macaddr"), validate=_macaddr),
    "macaddr8": FieldTypeDef("MACADDR8", cast=_cast("macaddr8"), validate=_macaddr),
    "uuid": FieldTypeDef("UUID", cast=_cast("uuid"), validate=_uuid),
    "money": FieldTypeDef("MONEY", cast=_cast("money")),
    "bit": FieldTypeDef("BIT VARYING", cast=_cast("bit varying"), validate=_string),  # var-length bit strings
    "interval": FieldTypeDef("INTERVAL", cast=_cast("interval"), validate=_string),
    "xml": FieldTypeDef("XML", cast=_cast("xml"), validate=_string),
    "int4range": FieldTypeDef("INT4RANGE", cast=_cast("int4range"), validate=_string),
    "numrange": FieldTypeDef("NUMRANGE", cast=_cast("numrange"), validate=_string),
    "tsrange": FieldTypeDef("TSRANGE", cast=_cast("tsrange"), validate=_string),
    "tstzrange": FieldTypeDef("TSTZRANGE", cast=_cast("tstzrange"), validate=_string),
    "daterange": FieldTypeDef("DATERANGE", cast=_cast("daterange"), validate=_string),
    "tsvector": FieldTypeDef("TSVECTOR", cast=_cast("tsvector"), validate=_string),
    "tsquery": FieldTypeDef("TSQUERY", cast=_cast("tsquery"), validate=_string),
    # Postgres array types (element validators reuse the scalar ones)
    "int_array": FieldTypeDef("INTEGER[]", cast=_cast("integer[]"), validate=_array(_int)),
    "bigint_array": FieldTypeDef("BIGINT[]", cast=_cast("bigint[]"), validate=_array(_int)),
    "number_array": FieldTypeDef("DOUBLE PRECISION[]", cast=_cast("double precision[]"), validate=_array(_number)),
    "boolean_array": FieldTypeDef("BOOLEAN[]", cast=_cast("boolean[]"), validate=_array(_boolean)),
    "text_array": FieldTypeDef("TEXT[]", cast=_cast("text[]"), validate=_array(_string)),
    "datetime_array": FieldTypeDef("TIMESTAMP WITH TIME ZONE[]", cast=_cast("timestamptz[]"), validate=_array(_datetime)),
    "date_array": FieldTypeDef("DATE[]", cast=_cast("date[]"), validate=_array(_date)),
    "uuid_array": FieldTypeDef("UUID[]", cast=_cast("uuid[]"), validate=_array(_uuid)),
    "inet_array": FieldTypeDef("INET[]", cast=_cast("inet[]"), validate=_array(_inet)),
    # Virtual field: no physical column; expression compiled at read time.
    "computed": FieldTypeDef("TEXT"),
}


def get_field_type(field_type: str) -> FieldTypeDef:
    """Look up a field type, raising on unknown types."""
    try:
        return FIELD_TYPES[field_type]
    except KeyError as exc:
        raise ValueError(f"unknown field type: {field_type!r}") from exc


def validate_value(field_type: str, value: Any) -> Any:
    """Validate/normalize a write value for a field type."""
    definition = get_field_type(field_type)
    if definition.validate is None:
        return value
    return definition.validate(value)
