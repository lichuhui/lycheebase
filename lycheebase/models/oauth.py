"""OAuth identity linking (PRD M1: OAuth 2.0 providers).

A user can have multiple linked identities (one row per provider identity).
The row binds a provider's opaque user id to a LycheeBase user; the user is
provisioned on first login via the same tenant flow as signup.
"""

from iceaxe import Field

from lycheebase.models.base import (
    UlidMixin,
    timestamp_field,
    ulid_field,
)

USER_IDENTITY_TABLE = "user_identity"

from datetime import datetime


class UserIdentity(UlidMixin):
    """A provider identity (provider + provider_user_id) linked to a user."""

    table_name = USER_IDENTITY_TABLE

    user_id: str = ulid_field("user_id")
    provider: str = Field(max_length=64)
    provider_user_id: str
    created_at: datetime = timestamp_field()
