"""Argon2id password hashing tests (PRD M1, OWASP)."""

from lycheebase.models.user import User
from lycheebase.services.passwords import hash_password, verify_password


def test_hash_is_argon2id():
    hashed = hash_password("correct horse battery staple")
    assert hashed.startswith("$argon2id$")


def test_round_trip():
    hashed = hash_password("s3cret!")
    assert verify_password("s3cret!", hashed) is True
    assert verify_password("wrong", hashed) is False


def test_verify_garbage_hash():
    assert verify_password("anything", "not-a-valid-hash") is False


def test_user_model_overrides():
    """The plugin's signup/login paths route through these."""
    hashed = User.get_password_hash("pw")
    assert hashed.startswith("$argon2id$")
    user = User(email="a@b.c", hashed_password=hashed)
    assert user.verify_password("pw") is True
    assert user.verify_password("nope") is False
