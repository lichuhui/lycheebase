"""M4 models: hooks, custom endpoints, webhooks, deliveries (PRD §4.2/§M4).

These tables configure Waymark-ified automation: ``hooks`` fire workflows on
record events, ``custom_endpoint`` maps a public slug to a workflow run,
``webhook`` registers an external URL, and ``webhook_delivery`` tracks each
delivery attempt (idempotency + status).
"""

from datetime import datetime
from typing import Any

from iceaxe import Field

from lycheebase.models.base import (
    UlidMixin,
    jsonb_field,
    timestamp_field,
    ulid_field,
)

HOOK_TABLE = "hook"
CUSTOM_ENDPOINT_TABLE = "custom_endpoint"
WEBHOOK_TABLE = "webhook"
WEBHOOK_DELIVERY_TABLE = "webhook_delivery"


class Hook(UlidMixin):
    """Fires a workflow on record events (create/update/delete)."""

    table_name = HOOK_TABLE

    account_id: str = ulid_field("account_id")
    collection_id: str = ulid_field("collection_id")
    event: str  # create | update | delete
    workflow: str  # workflow name (e.g. RecordHookWorkflow)
    is_active: bool = True
    config: dict[str, Any] | None = jsonb_field(default=None)
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()


class CustomEndpoint(UlidMixin):
    """Public slug mapped to a workflow invocation."""

    table_name = CUSTOM_ENDPOINT_TABLE

    account_id: str = ulid_field("account_id")
    slug: str = Field(unique=True)
    workflow: str
    description: str | None = None
    is_active: bool = True
    config: dict[str, Any] | None = jsonb_field(default=None)
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()


class Webhook(UlidMixin):
    """Registered webhook URL + event filter."""

    table_name = WEBHOOK_TABLE

    account_id: str = ulid_field("account_id")
    url: str
    events: list[str] = jsonb_field(default_factory=list)  # empty = all
    is_active: bool = True
    secret: str | None = None
    created_by: str = ulid_field("created_by")
    created_at: datetime = timestamp_field()


class WebhookDelivery(UlidMixin):
    """One delivery attempt of a webhook payload (idempotency key = id)."""

    table_name = WEBHOOK_DELIVERY_TABLE

    account_id: str = ulid_field("account_id")
    webhook_id: str = ulid_field("webhook_id")
    event: str
    payload: dict[str, Any] | None = jsonb_field(default=None)
    status: str = "pending"  # pending | success | failed
    response_status: int | None = None
    error: str | None = None
    created_at: datetime = timestamp_field()
    updated_at: datetime = timestamp_field()


class WorkflowDef(UlidMixin):
    """User-registered workflow definition (name + description).

    Runs against a workflow require a matching Python Workflow class; a
    def-only workflow reports "requires code implementation" at run time.
    """

    table_name = "workflow_def"

    name: str = Field(unique=True)
    description: str | None = None
    steps: list[dict[str, Any]] | None = jsonb_field(default=None)
    created_at: datetime = timestamp_field()
