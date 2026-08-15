"""Filter compilation primitives (shared by query engine and rule engine).

``compile_filter`` turns a JSON filter spec (field/op/value + and/or nesting)
into a parameterized SQL WHERE fragment. The rule engine (services/rules.py)
extends it with ``macro`` nodes; the record service applies both.
"""

from typing import Any

from lycheebase.services.types import get_field_type, validate_value

# Allowed filter operators -> SQL fragment (value placeholder appended later)
_OPERATORS: dict[str, str] = {
    "eq": "=",
    "ne": "!=",
    "gt": ">",
    "gte": ">=",
    "lt": "<",
    "lte": "<=",
    "in": "= ANY",
    "not_in": "!= ALL",
    "like": "LIKE",
    "ilike": "ILIKE",
    "not_ilike": "NOT ILIKE",
    "between": "BETWEEN",
    "contains": "@>",
    "is_null": "IS NULL",
    "is_not_null": "IS NOT NULL",
}

_NULL_OPS = {"is_null", "is_not_null"}
_IN_LIST_OPS = {"in", "not_in"}


class QueryError(ValueError):
    """Invalid query/filter specification."""


def _coerce_filter_value(field_type: str, op: str, value: Any) -> Any:
    """Validate/normalize a filter value; None allowed only for null ops."""
    if op in _NULL_OPS:
        return None
    if op in _IN_LIST_OPS:
        if not isinstance(value, list):
            raise QueryError(f"{op} requires a list value")
        if op == "not_in" and not value:
            raise QueryError("not_in requires a non-empty list")
        return [validate_value(field_type, v) for v in value]
    if op in ("ilike", "not_ilike"):
        return str(value)
    if op == "between":
        if not isinstance(value, list) or len(value) != 2:
            raise QueryError("between requires [min, max]")
        return [validate_value(field_type, v) for v in value]
    return validate_value(field_type, value)


def compile_filter(
    spec: Any,
    field_types: dict[str, str],
    params: list[Any],
    unquoted_fields: set[str] | None = None,
    expr_fields: dict[str, str] | None = None,
) -> str:
    """Compile a filter spec to SQL, appending parameters to ``params``.

    Spec shape (JSON):
      {"op": "and"|"or", "children": [<filter>, ...]}
      {"field": "<col>", "op": "<operator>", "value": <any>}
    A list under ``children`` without an explicit ``op`` defaults to ``and``.
    """
    if not isinstance(spec, dict):
        raise QueryError("filter must be an object")

    op = spec.get("op", "and")
    children = spec.get("children")
    if op in ("and", "or") or children is not None:
        if not isinstance(children, list):
            raise QueryError(f"{op} filter requires a 'children' list")
        if not children:
            return "TRUE"
        compiled = [compile_filter(child, field_types, params) for child in children]
        return f"({' AND '.join(compiled) if op == 'and' else ' OR '.join(compiled)})"

    field = spec.get("field")
    if not isinstance(field, str):
        raise QueryError("filter requires a 'field'")
    if field not in field_types:
        raise QueryError(f"unknown field {field!r}")

    operator = spec.get("op")
    if operator not in _OPERATORS:
        raise QueryError(f"unsupported operator {operator!r}")

    field_type = field_types[field]
    # Aggregate aliases (HAVING) must be referenced unquoted — PG treats
    # quoted names as columns, bare names as SELECT-list aliases.
    if expr_fields and field in expr_fields:
        quoted = expr_fields[field]  # raw aggregate expression (HAVING)
    else:
        quoted = field if (unquoted_fields and field in unquoted_fields) else f'"{field}"'
    if operator in _NULL_OPS:
        return f"{quoted} {_OPERATORS[operator]}"

    normalized = _coerce_filter_value(field_type, operator, spec.get("value"))
    if operator == "between":
        params.extend(normalized)
        return f"{quoted} BETWEEN ${len(params) - 1} AND ${len(params)}"
    params.append(normalized)
    param = f"${len(params)}"

    if operator in _IN_LIST_OPS:
        return f"{quoted} {_OPERATORS[operator]} ({param})"
    if operator == "contains":
        return f"{quoted} {_OPERATORS[operator]} {param}::jsonb"

    if operator in ("ilike", "not_ilike"):
        # inet/cidr/macaddr 无 ~~* 运算符——左操作数 cast ::text
        if field_type in ("inet", "cidr", "macaddr", "macaddr8"):
            return f"{quoted}::text {_OPERATORS[operator]} {param}"
        return f"{quoted} {_OPERATORS[operator]} {param}{get_field_type(field_type).cast}"
    return f"{quoted} {_OPERATORS[operator]} {param}{get_field_type(field_type).cast}"
