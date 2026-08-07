"""Compat shim: 26-char ULID string ids vs mountaineer-auth's UUID assumption.

``mountaineer_auth.dependencies.core.peek_user_id`` decodes the JWT ``user_id``
through ``uuid.UUID``. LycheeBase stores ULIDs as 26-char strings, so that
callable is replaced with ``str`` (identity for strings, valid in type
annotations). PRD risk-register pattern: reuse the plugin's JWT session flow,
adapt at the boundary.
"""

import mountaineer_auth.dependencies.core as _auth_core

_auth_core.UUID = str  # ty: ignore[invalid-assignment]
