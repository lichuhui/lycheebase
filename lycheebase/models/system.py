"""Core LycheeBase system tables.

Static TableBase models for multi-tenancy, identity, and metadata. All primary
keys are 26-char ULID strings stored in ``varchar`` columns; table names use
snake_case explicitly.
"""

from datetime import datetime

from iceaxe import Field

from lycheebase.models.base import (
    UlidMixin,
    jsonb_field,
    timestamp_field,
    ulid_field,
)

# snake_case table names (iceaxe defaults to the lowercased class name)
ACCOUNT_TABLE = "account"
MEMBERSHIP_TABLE = "user_account_membership"
ROLE_TABLE = "role"
PERMISSION_TABLE = "permission"
USER_GROUP_TABLE = "user_group"
GROUP_MEMBERSHIP_TABLE = "group_membership"


class Account(UlidMixin):
    """Tenant / organization account."""

    table_name = ACCOUNT_TABLE

    code: str = Field(unique=True)
    name: str
    is_active: bool = True
    is_single_tenant: bool = False
    settings: dict | None = jsonb_field(default=None)
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class UserAccountMembership(UlidMixin):
    """Many-to-many link between users and accounts (multi-tenancy)."""

    table_name = MEMBERSHIP_TABLE

    user_id: str = ulid_field("user_id")
    account_id: str = ulid_field("account_id")
    role: str = "member"
    is_default: bool = False
    created_at: datetime = timestamp_field()


class Role(UlidMixin):
    """Role definition within an account."""

    table_name = ROLE_TABLE

    account_id: str = ulid_field("account_id")
    name: str
    description: str | None = None
    permissions: list[str] = jsonb_field(default_factory=list)
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class Permission(UlidMixin):
    """Global permission registry (keys referenced by roles)."""

    table_name = PERMISSION_TABLE

    key: str = Field(unique=True)
    name: str
    description: str | None = None


class UserGroup(UlidMixin):
    """Group of users within an account."""

    table_name = USER_GROUP_TABLE

    account_id: str = ulid_field("account_id")
    name: str
    description: str | None = None
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class GroupMembership(UlidMixin):
    """Many-to-many link between users and user groups."""

    table_name = GROUP_MEMBERSHIP_TABLE

    user_id: str = ulid_field("user_id")
    group_id: str = ulid_field("group_id")
    created_at: datetime = timestamp_field()
