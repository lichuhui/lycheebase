"""Account code generator service (PRD F1.13).

Generates unique account codes in ``XX####`` format (2 uppercase letters + 4
digits). Ported from SnackBase: starts at ``AA0001``, increments lexicographically,
and skips the ``SY`` range reserved for system accounts. Total capacity
6,760,000 codes.
"""

import re
from collections.abc import Iterable


class AccountCodeExhaustedError(Exception):
    """Raised when all possible account codes have been exhausted."""

    def __init__(self) -> None:
        super().__init__(
            "All 6,760,000 possible account codes have been exhausted. "
            "Consider implementing an extended code format."
        )


class AccountCodeGenerator:
    """Generator for unique account codes in ``XX####`` format."""

    PATTERN = re.compile(r"^[A-Z]{2}\d{4}$")
    LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    MAX_CODES = 6_760_000

    @classmethod
    def validate(cls, account_code: str) -> bool:
        """Return True if ``account_code`` matches the XX#### format."""
        if not isinstance(account_code, str):
            return False
        return bool(cls.PATTERN.match(account_code))

    @classmethod
    def generate(cls, existing_codes: Iterable[str] | None = None) -> str:
        """Generate the next unused code, starting from ``AA0001``.

        The caller must fetch ``existing_codes`` within a transaction
        (SERIALIZABLE/REPEATABLE READ) to prevent races on concurrent signups.
        """
        existing = set(existing_codes) if existing_codes else set()
        if not existing:
            return "AA0001"  # skip 0000 for aesthetics

        highest = cls._find_highest_code(existing)
        next_code = cls._increment_code(highest)
        attempts = 0
        while next_code in existing:
            next_code = cls._increment_code(next_code)
            attempts += 1
            if attempts >= cls.MAX_CODES:
                raise AccountCodeExhaustedError()
        return next_code

    @classmethod
    def _find_highest_code(cls, existing_codes: set[str]) -> str:
        valid = [
            code for code in existing_codes
            if cls.validate(code) and not code.startswith("SY")
        ]
        if not valid:
            return "AA0000"
        return max(valid, key=cls._code_sort_key)

    @classmethod
    def _code_sort_key(cls, account_code: str) -> tuple[int, int, int]:
        return (
            cls.LETTERS.index(account_code[0]),
            cls.LETTERS.index(account_code[1]),
            int(account_code[2:]),
        )

    @classmethod
    def _increment_code(cls, account_code: str) -> str:
        first_idx = cls.LETTERS.index(account_code[0])
        second_idx = cls.LETTERS.index(account_code[1])
        number = int(account_code[2:]) + 1

        if number > 9999:
            number = 0
            second_idx += 1
            if second_idx > 25:
                second_idx = 0
                first_idx += 1
                if first_idx > 25:
                    raise AccountCodeExhaustedError()

        # Skip the SY range (reserved for system accounts)
        if first_idx == cls.LETTERS.index("S") and second_idx == cls.LETTERS.index("Y"):
            second_idx += 1
            number = 0

        return f"{cls.LETTERS[first_idx]}{cls.LETTERS[second_idx]}{number:04d}"
