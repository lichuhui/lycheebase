"""LycheeBase data models.

Exports the Iceaxe TableBase models for migrations and queries.
"""

from iceaxe.base import DBModelMetaclass  # type: ignore[import]
from mountaineer_auth.models import VerificationState as PluginVerificationState

from lycheebase.models.api_key import ApiKey
from lycheebase.models.email_template import EmailTemplate
from lycheebase.models.file import FileModel
from lycheebase.models.oauth import UserIdentity
from lycheebase.models.automation import (
    CustomEndpoint,
    Hook,
    Webhook,
    WebhookDelivery,
)
from lycheebase.models.collections import Collection, CollectionField
from lycheebase.models.security import AuditLog, CollectionRule, SqlMacro
from lycheebase.models.system import (
    Account,
    GroupMembership,
    Permission,
    Role,
    UserAccountMembership,
    UserGroup,
)
from lycheebase.models.user import User, VerificationState

# The plugin's own VerificationState registers itself (autodetect=True) but
# uses timezone-naive timestamps. LycheeBase manages the verificationstate
# table with its own ULID + timezone-aware model, so drop the plugin's class
# from the iceaxe registry to avoid conflicting migration definitions.
if PluginVerificationState in DBModelMetaclass._registry:  # noqa: SLF001
    DBModelMetaclass._registry.remove(PluginVerificationState)

__all__ = [
    "Account",
    "User",
    "VerificationState",
    "UserAccountMembership",
    "Role",
    "Permission",
    "UserGroup",
    "GroupMembership",
    "Collection",
    "CollectionField",
    "CollectionRule",
    "SqlMacro",
    "AuditLog",
    "Hook",
    "CustomEndpoint",
    "Webhook",
    "WebhookDelivery",
    "ApiKey",
    "EmailTemplate",
    "FileModel",
    "UserIdentity",
]
