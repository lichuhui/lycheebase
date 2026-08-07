"""LycheeBase package.

Importing the package applies the mountaineer-auth ULID compat shim
(``lycheebase.services.auth_compat``) so the plugin's session dependencies work
with 26-char ULID string primary keys.
"""

import lycheebase.services.auth_compat  # noqa: F401  # applies the ULID compat shim
