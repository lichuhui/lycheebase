"""LycheeBase user identity model.

Inherits mountaineer-auth's ``UserAuthMixin`` but overrides the primary key
with a 26-char ULID string and swaps the plugin's default bcrypt for Argon2id
(OWASP). The overridden hash methods route the plugin's signup/login flows to
``lycheebase.services.passwords`` unchanged (PRD M1 risk R2 avoided).
"""

from datetime import datetime

from iceaxe import Field
from mountaineer_auth.models import UserAuthMixin, VerificationType  # type: ignore[import]

from lycheebase.models.base import UlidMixin, timestamp_field, ulid_field, ulid_pk
from lycheebase.services.passwords import hash_password, verify_password


class User(UlidMixin, UserAuthMixin):
    """LycheeBase user account with a 26-char ULID primary key."""

    # Explicit override: UserAuthMixin declares a UUID id; ULID string wins.
    id: str = ulid_pk()

    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()

    # Admin can deactivate an account; login is rejected while False.
    is_active: bool = True

    # Multi-tenancy: users can belong to multiple accounts. The auth plugin
    # keeps email/hashed_password/is_verified/is_admin from UserAuthMixin.

    @staticmethod
    def get_password_hash(password: str) -> str:
        """Argon2id hash, replacing the plugin's bcrypt default."""
        return hash_password(password)

    def verify_password(self, plain_password: str) -> bool:
        """Verify against an Argon2id hash."""
        return verify_password(plain_password, self.hashed_password)

    def __str__(self) -> str:
        return self.email


class VerificationState(UlidMixin):
    """ULID-based verification/password-reset token.

    mountaineer-auth requires a verification state model. We replace its
    default UUID id with a 26-char ULID string, keeping the same semantics.
    """

    table_name = "verification_state"

    id: str = ulid_pk()
    code: str
    user_id: str = ulid_field("user_id")
    verification_type: VerificationType
    expiration_date: datetime = timestamp_field()
    is_used: bool = False
