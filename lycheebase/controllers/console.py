"""Admin console view controllers (PRD M5: 统一前端).

Each console page is a Mountaineer controller with a minimal ``render`` (the
shell data is static; live data is fetched client-side from the headless API
at ``/api/v1`` with the session cookie).
"""

from mountaineer import ControllerBase, RenderBase  # type: ignore[import]

from lycheebase.config import AppConfig, get_config


class ConsoleRender(RenderBase):
    app_name: str
    version: str


class DashboardController(ControllerBase):
    """Admin dashboard: account overview."""

    url = "/dashboard"
    view_path = "/app/dashboard/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )


class CollectionsController(ControllerBase):
    """Collection browser + schema builder."""

    url = "/collections"
    view_path = "/app/collections/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )


class RecordsController(ControllerBase):
    """Records browser for a selected collection."""

    url = "/records"
    view_path = "/app/records/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )


class AuditController(ControllerBase):
    """Audit log viewer."""

    url = "/audit"
    view_path = "/app/audit/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )


class GroupsController(ControllerBase):
    """User group management."""

    url = "/groups"
    view_path = "/app/groups/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )


class UsersController(ControllerBase):
    """Account members + roles."""

    url = "/users"
    view_path = "/app/users/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class RolesController(ControllerBase):
    """Roles + permission matrix."""

    url = "/roles"
    view_path = "/app/roles/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class MacrosController(ControllerBase):
    """SQL macro management."""

    url = "/macros"
    view_path = "/app/macros/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class MigrationsController(ControllerBase):
    """Iceaxe migration revisions."""

    url = "/migrations"
    view_path = "/app/migrations/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class AccountsController(ControllerBase):
    """Account memberships + default switching."""

    url = "/accounts"
    view_path = "/app/accounts/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class AnalyticsController(ControllerBase):
    """Aggregation explorer."""

    url = "/analytics"
    view_path = "/app/analytics/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class ApiKeysController(ControllerBase):
    """API key management."""

    url = "/api_keys"
    view_path = "/app/api_keys/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class WorkflowsController(ControllerBase):
    """Workflow registry + manual runs."""

    url = "/workflows"
    view_path = "/app/workflows/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class ConfigurationController(ControllerBase):
    """Application configuration."""

    url = "/configuration"
    view_path = "/app/configuration/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class EmailTemplatesController(ControllerBase):
    """Email template management."""

    url = "/email_templates"
    view_path = "/app/email_templates/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class WorkersController(ControllerBase):
    """Waymark worker health + queue depth."""

    url = "/workers"
    view_path = "/app/workers/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(app_name=config.APP_NAME, version=config.APP_VERSION)


class AutomationController(ControllerBase):
    """Automation hub: hooks / webhooks / endpoints / schedules."""

    url = "/automation"
    view_path = "/app/automation/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME, version=config.APP_VERSION
        )
class PermissionsController(ControllerBase):
    """Permissions matrix console page."""
    url = "/permissions"
    view_path = "/app/permissions/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class HooksController(ControllerBase):
    """Record hooks console page."""
    url = "/hooks"
    view_path = "/app/hooks/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class CustomEndpointsController(ControllerBase):
    """Custom endpoints console page."""
    url = "/custom_endpoints"
    view_path = "/app/custom_endpoints/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class WebhooksController(ControllerBase):
    """Outbound webhooks console page."""
    url = "/webhooks"
    view_path = "/app/webhooks/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class ScheduledTasksController(ControllerBase):
    """Scheduled tasks console page."""
    url = "/scheduled_tasks"
    view_path = "/app/scheduled_tasks/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class BuilderController(ControllerBase):
    """Collection builder console page."""
    url = "/builder"
    view_path = "/app/builder/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class SecurityController(ControllerBase):
    """Security overview console page."""
    url = "/security"
    view_path = "/app/security/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class ApiDocsController(ControllerBase):
    """API reference console page."""
    url = "/api_docs"
    view_path = "/app/api_docs/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class ProfileController(ControllerBase):
    """Profile console page."""
    url = "/profile"
    view_path = "/app/profile/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class NotificationsController(ControllerBase):
    """Realtime notifications console page."""
    url = "/notifications"
    view_path = "/app/notifications/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )


class DataExportController(ControllerBase):
    """Data export console page."""
    url = "/data_export"
    view_path = "/app/data_export/page.tsx"

    def render(self) -> ConsoleRender:
        config = get_config()
        return ConsoleRender(
            app_name=config.APP_NAME,
            version=config.APP_VERSION,
        )
