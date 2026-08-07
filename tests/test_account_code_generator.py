"""Account code generator tests (PRD F1.13).

Ported from SnackBase's test_account_code_generator.py: format validation,
increment sequence, and SY-reserved-range skipping.
"""

import pytest

from lycheebase.services.account_code import (
    AccountCodeExhaustedError,
    AccountCodeGenerator,
)


@pytest.mark.parametrize(
    "code",
    ["AB1234", "XY9876", "AA0001", "ZZ9999", "AA0000", "MN5432"],
)
def test_validate_valid_ids(code: str):
    assert AccountCodeGenerator.validate(code) is True


@pytest.mark.parametrize("code", ["ab1234", "Ab1234", "aB1234", "xy9876", "A1234", "AB123", "AB12345"])
def test_validate_invalid_ids(code: str):
    assert AccountCodeGenerator.validate(code) is False


def test_validate_non_string():
    assert AccountCodeGenerator.validate(123456) is False


def test_generate_empty_starts_at_aa0001():
    assert AccountCodeGenerator.generate([]) == "AA0001"


def test_generate_increments():
    assert AccountCodeGenerator.generate(["AA0001"]) == "AA0002"
    assert AccountCodeGenerator.generate(["AA9999"]) == "AB0000"
    assert AccountCodeGenerator.generate(["ZZ9998"]) == "ZZ9999"


def test_generate_skips_existing_and_sy_range():
    # SY is reserved for system accounts and never generated
    assert AccountCodeGenerator.generate(["SX9999"]) == "SZ0000"
    # Existing codes are skipped
    assert AccountCodeGenerator.generate(["AA0001", "AA0002"]) == "AA0003"


def test_generate_ignores_sy_in_highest_lookup():
    # An existing SY code must not shift generation into the SY range
    assert AccountCodeGenerator.generate(["SY0000", "SX0001"]) == "SX0002"


def test_generate_exhausted():
    with pytest.raises(AccountCodeExhaustedError):
        AccountCodeGenerator.generate(["ZZ9999"])
