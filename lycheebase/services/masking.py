"""PII masking service (port of snackbase ``pii_masking_service``).

Masks sensitive values by mask type when the viewer lacks the ``pii_access``
group. Mask types: email, ssn, phone, name, full, custom (custom = full).
"""

import re
from typing import Any

# Users in this group always see unmasked values.
PII_ACCESS_GROUP = "pii_access"


def should_mask(groups: list[str]) -> bool:
    return PII_ACCESS_GROUP not in groups


def mask_email(value: str) -> str:
    """j***@example.com — first char of local part, full domain."""
    if not value or "@" not in value:
        return value
    local, domain = value.split("@", 1)
    if not local:
        return value
    return f"{local[0]}***@{domain}"


def mask_ssn(value: str) -> str:
    """***-**-**** for 9-digit SSNs, else mask all digits."""
    if not value:
        return value
    digits = re.sub(r"\D", "", value)
    if len(digits) == 9:
        return "***-**-****"
    return re.sub(r"\d", "*", value)


def mask_phone(value: str) -> str:
    """+1-***-***-4567 — country code + last 4 digits."""
    if not value:
        return value
    digits = re.sub(r"\D", "", value)
    if len(digits) < 4:
        return re.sub(r"\d", "*", value)
    if value.strip().startswith("+"):
        country = re.match(r"(\+\d{1,3})", value)
        if country:
            return f"{country.group(1)}-***-***-{digits[-4:]}"
    return f"***-***-{digits[-4:]}"


def mask_name(value: str) -> str:
    """J*** D*** — first char of each word."""
    if not value:
        return value
    return " ".join(
        word[0] + "***" for word in value.split() if word
    )


def mask_full(value: str) -> str:
    """Same-length asterisks."""
    if not value:
        return value
    return "*" * len(value)


def mask_value(value: Any, mask_type: str) -> Any:
    """Mask a value by mask type; unknown types pass through unchanged."""
    if value is None:
        return None
    text = str(value)
    mask_type = (mask_type or "").lower()
    if mask_type == "email":
        return mask_email(text)
    if mask_type == "ssn":
        return mask_ssn(text)
    if mask_type == "phone":
        return mask_phone(text)
    if mask_type == "name":
        return mask_name(text)
    if mask_type in ("full", "custom"):
        return mask_full(text)
    return value
