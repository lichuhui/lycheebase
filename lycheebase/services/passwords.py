"""Password hashing (Argon2id, OWASP recommendation).

Swaps mountaineer-auth's default bcrypt for Argon2id. The plugin's controllers
call ``AUTH_USER.get_password_hash`` (signup) and ``user.verify_password``
(login) — both overridden in ``lycheebase.models.User`` to route here, so the
plugin's JWT session flow is reused unchanged (PRD M1 risk R2 avoided).
"""

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    """Hash a plaintext password with Argon2id."""
    return _hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Return True if ``plain_password`` matches an Argon2id hash."""
    try:
        return _hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False
