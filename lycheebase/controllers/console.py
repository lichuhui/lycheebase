"""Admin console view controllers (PRD M5: 统一前端).

Each console page is a Mountaineer controller with a minimal ``render`` (the
shell data is static; live data is fetched client-side from the headless API
at ``/api/v1`` with the session cookie).
"""

from fastapi import Request
from mountaineer import ControllerBase, RenderBase  # type: ignore[import]

from lycheebase.config import AppConfig, get_config


class ConsoleRender(RenderBase):
    app_name: str
    version: str
    locale: str = "en"


class ConsoleController(ControllerBase):
    """Base controller: inject the UI locale from the lb_locale cookie so
    React SSR renders menus/pages in the user's language on first paint."""

    def render(self, request: Request) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
            locale=request.cookies.get("lb_locale", "en"),
        )


class DashboardController(ConsoleController):
    """Admin dashboard: account overview."""

    url = "/dashboard"
    view_path = "/app/dashboard/page.tsx"

class CollectionsController(ConsoleController):
    """Collection browser + schema builder."""

    url = "/collections"
    view_path = "/app/collections/page.tsx"

class RecordsController(ConsoleController):
    """Records browser for a selected collection."""

    url = "/records"
    view_path = "/app/records/page.tsx"

class AuditController(ConsoleController):
    """Audit log viewer."""

    url = "/audit"
    view_path = "/app/audit/page.tsx"

class GroupsController(ConsoleController):
    """User group management."""

    url = "/groups"
    view_path = "/app/groups/page.tsx"

class UsersController(ConsoleController):
    """Account members + roles."""

    url = "/users"
    view_path = "/app/users/page.tsx"

class RolesController(ConsoleController):
    """Roles + permission matrix."""

    url = "/roles"
    view_path = "/app/roles/page.tsx"

class MacrosController(ConsoleController):
    """SQL macro management."""

    url = "/macros"
    view_path = "/app/macros/page.tsx"

class MigrationsController(ConsoleController):
    """Iceaxe migration revisions."""

    url = "/migrations"
    view_path = "/app/migrations/page.tsx"

class AccountsController(ConsoleController):
    """Account memberships + default switching."""

    url = "/accounts"
    view_path = "/app/accounts/page.tsx"

class AnalyticsController(ConsoleController):
    """Aggregation explorer."""

    url = "/analytics"
    view_path = "/app/analytics/page.tsx"

class ApiKeysController(ConsoleController):
    """API key management."""

    url = "/api_keys"
    view_path = "/app/api_keys/page.tsx"

class WorkflowsController(ConsoleController):
    """Workflow registry + manual runs."""

    url = "/workflows"
    view_path = "/app/workflows/page.tsx"

class ConfigurationController(ConsoleController):
    """Application configuration."""

    url = "/configuration"
    view_path = "/app/configuration/page.tsx"

class EmailTemplatesController(ConsoleController):
    """Email template management."""

    url = "/email_templates"
    view_path = "/app/email_templates/page.tsx"

class WorkersController(ConsoleController):
    """Waymark worker health + queue depth."""

    url = "/workers"
    view_path = "/app/workers/page.tsx"

class AutomationController(ConsoleController):
    """Automation hub: hooks / webhooks / endpoints / schedules."""

    url = "/automation"
    view_path = "/app/automation/page.tsx"

class PermissionsController(ConsoleController):
    """Permissions matrix console page."""
    url = "/permissions"
    view_path = "/app/permissions/page.tsx"

class HooksController(ConsoleController):
    """Record hooks console page."""
    url = "/hooks"
    view_path = "/app/hooks/page.tsx"

class CustomEndpointsController(ConsoleController):
    """Custom endpoints console page."""
    url = "/custom_endpoints"
    view_path = "/app/custom_endpoints/page.tsx"

class WebhooksController(ConsoleController):
    """Outbound webhooks console page."""
    url = "/webhooks"
    view_path = "/app/webhooks/page.tsx"

class ScheduledTasksController(ConsoleController):
    """Scheduled tasks console page."""
    url = "/scheduled_tasks"
    view_path = "/app/scheduled_tasks/page.tsx"

class BuilderController(ConsoleController):
    """Collection builder console page."""
    url = "/builder"
    view_path = "/app/builder/page.tsx"

class SecurityController(ConsoleController):
    """Security overview console page."""
    url = "/security"
    view_path = "/app/security/page.tsx"

class ApiDocsController(ConsoleController):
    """API reference console page."""
    url = "/api_docs"
    view_path = "/app/api_docs/page.tsx"

class ProfileController(ConsoleController):
    """Profile console page."""
    url = "/profile"
    view_path = "/app/profile/page.tsx"

class NotificationsController(ConsoleController):
    """Realtime notifications console page."""
    url = "/notifications"
    view_path = "/app/notifications/page.tsx"

class DataExportController(ConsoleController):
    """Data export console page."""
    url = "/data_export"
    view_path = "/app/data_export/page.tsx"

