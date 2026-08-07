"""Email template model (PRD §4.2)."""

from datetime import datetime

from lycheebase.models.base import (
    UlidMixin,
    timestamp_field,
    ulid_field,
)

EMAIL_TEMPLATE_TABLE = "email_template"


class EmailTemplate(UlidMixin):
    """Named email template (subject/body) for account workflows."""

    table_name = EMAIL_TEMPLATE_TABLE

    account_id: str = ulid_field("account_id")
    name: str
    subject: str
    body: str
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()
