"""Mountaineer application assembly.

Creates the ``AppController``, registers core controllers, and applies global
metadata and logging middleware.
"""

import asyncio
from importlib.metadata import PackageNotFoundError, distribution
from typing import Any
from pathlib import Path

from mountaineer import AppController
from mountaineer.client_compiler.postcss import PostCSSBundler
from mountaineer.plugin import BuildConfig, MountaineerPlugin
from mountaineer.render import LinkAttribute, Metadata
from mountaineer_auth.controllers.signup_controller import SignupController as PluginSignupController
from mountaineer_auth.plugin import AUTH_PLUGIN_CONTROLLERS
from mountaineer_auth.views import get_auth_view_path

from lycheebase.config import AppConfig, get_config
from lycheebase.services.db import ensure_waymark_env
from lycheebase.controllers.api import register_api_routes  # type: ignore[import]
from lycheebase.controllers.api_ext import register_ext_routes  # type: ignore[import]
from lycheebase.controllers.oauth import router as oauth_router  # type: ignore[import]
from lycheebase.controllers.saml import router as saml_router  # type: ignore[import]
from lycheebase.controllers.sso_login import LoginController as SsoLoginController  # type: ignore[import]
from lycheebase.controllers.console import (
    AccountsController,
    AnalyticsController,
    ApiKeysController,
    AuditController,
    AutomationController,
    ConfigurationController,
    EmailTemplatesController,
    CollectionsController,
    DashboardController,
    GroupsController,
    MacrosController,
    MigrationsController,
    RecordsController,
    RolesController,
    UsersController,
    WorkersController,
    WorkflowsController,
    PermissionsController,
    HooksController,
    CustomEndpointsController,
    WebhooksController,
    ScheduledTasksController,
    BuilderController,
    SecurityController,
    ApiDocsController,
    ProfileController,
    NotificationsController,
    DataExportController,
)  # type: ignore[import]


from lycheebase.controllers.auth import LogoutController, SignupController as TenantSignupController  # type: ignore[import]
from lycheebase.controllers.health import register_health_routes  # type: ignore[import]
from lycheebase.controllers.home import HomeController  # type: ignore[import]
from lycheebase.services.middleware import (  # type: ignore[import]
    AuthRedirectMiddleware,
    CorrelationIdMiddleware,
    RateLimitMiddleware,
    SecurityHeadersMiddleware,
)


def _view_root(config: AppConfig) -> tuple[AppConfig, Path | None]:
    """Resolve the views dir, falling back to the local package when running
    from a bare checkout (``lycheebase`` not installed as a distribution)."""
    if config.PACKAGE:
        try:
            distribution(config.PACKAGE)
        except PackageNotFoundError:
            return config.model_copy(update={"PACKAGE": None}), Path(__file__).parent / "views"
    return config, None


def create_app() -> AppController:
    """Build and return the assembled LycheeBase Mountaineer application."""
    config, view_root = _view_root(get_config())
    ensure_waymark_env(config)
    global_metadata = Metadata(
        title=config.APP_NAME,
        links=[
            LinkAttribute(
                rel="stylesheet",
                href="/static/app_globals.css",
            ),
        ],
    )

    controller = AppController(
        config=config,
        name=config.APP_NAME,
        version=config.APP_VERSION,
        global_metadata=global_metadata,
        custom_builders=[PostCSSBundler()],
        view_root=view_root,
    )

    # Core controllers
    controller.register(HomeController())
    # M5 admin console pages
    controller.register(DashboardController())
    controller.register(CollectionsController())
    controller.register(AutomationController())
    controller.register(RecordsController())
    controller.register(AuditController())
    controller.register(GroupsController())
    controller.register(UsersController())
    controller.register(RolesController())
    controller.register(MacrosController())
    controller.register(MigrationsController())
    controller.register(AccountsController())
    controller.register(AnalyticsController())
    controller.register(ApiKeysController())
    controller.register(WorkflowsController())
    controller.register(ConfigurationController())
    controller.register(EmailTemplatesController())
    controller.register(WorkersController())
    controller.register(PermissionsController())
    controller.register(HooksController())
    controller.register(CustomEndpointsController())
    controller.register(WebhooksController())
    controller.register(ScheduledTasksController())
    controller.register(BuilderController())
    controller.register(SecurityController())
    controller.register(ApiDocsController())
    controller.register(ProfileController())
    controller.register(NotificationsController())
    controller.register(DataExportController())

    # Health probes: exact-path FastAPI routes (/health, /ready, /live)
    register_health_routes(controller.app)

    # Headless BaaS API (/api/v1/*) + BaaS middleware (rate limit, security headers)
    register_api_routes(controller.app)
    register_ext_routes(controller.app)
    controller.app.add_middleware(CorrelationIdMiddleware)
    controller.app.include_router(oauth_router)
    controller.app.include_router(saml_router)
    controller.app.add_middleware(RateLimitMiddleware)
    # Console pages require a session — guests bounce to /auth/login
    controller.app.add_middleware(AuthRedirectMiddleware)
    controller.app.add_middleware(SecurityHeadersMiddleware)

    # Start Postgres LISTEN/NOTIFY event fan-out on first request (PRD M6).
    # Mountaineer's AppController.app does not expose Starlette lifespan hooks,
    # so a tiny startup middleware lazily boots the listener once per process.
    from lycheebase.services import events as _events
    from lycheebase.services.db import dsn_from_config

    _listener_lock: asyncio.Lock = asyncio.Lock()
    _listener_started: bool = False

    async def _ensure_listener() -> None:
        nonlocal _listener_started
        if not _listener_started:
            async with _listener_lock:
                    # running 滞留守卫：上次进程中断遗留的 running 实例标记 failed（ADR-0007 M2）
                    import asyncpg
                    try:
                        _rg = await asyncpg.connect(dsn_from_config(get_config()))
                        try:
                            await _rg.execute(
                                "UPDATE runner_instances SET current_status='failed', "
                                "error='interrupted: server restarted' "
                                "WHERE current_status='running'",
                            )
                        finally:
                            await _rg.close()
                    except Exception:
                        pass  # DB 暂不可达时跳过；下次启动再清理
                    await _events.start_postgres_listener(dsn_from_config(get_config()))
                    # 服务内 cron 调度循环（waymark worker 非常驻；每 30s 扫到期调度）
                    from lycheebase.services.scheduler import run_due_schedules

                    async def _scheduler_loop() -> None:
                        while True:
                            try:
                                await run_due_schedules()
                            except Exception:
                                pass  # DB 瞬断等；下轮再试
                            await asyncio.sleep(30)

                    asyncio.create_task(_scheduler_loop())
                    _listener_started = True

    class _EventListenerMiddleware:
        def __init__(self, asgi_app: Any) -> None:
            self.asgi_app = asgi_app

        async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
            if scope.get("type") == "http":
                asyncio.create_task(_ensure_listener())
            await self.asgi_app(scope, receive, send)

    controller.app.add_middleware(_EventListenerMiddleware)

    # Auth plugin (login / signup / logout / verify / reset)
    # Signup + logout get LOCAL subclasses (i18n view / login redirect);
    # signup is registered as a plain controller below so Mountaineer
    # builds its SSR from OUR view instead of the plugin's precompiled one.
    from mountaineer_auth.controllers.login_controller import (
        LoginController as PluginLoginController,
    )
    from mountaineer_auth.controllers.logout_controller import (
        LogoutController as PluginLogoutController,
    )

    auth_controllers = [
        LogoutController if c is PluginLogoutController else c
        for c in AUTH_PLUGIN_CONTROLLERS
    ]
    auth_controllers = [
        c for c in auth_controllers if c is not PluginSignupController
    ]
    # The plugin's login is replaced by the SSO login page, registered as a
    # normal controller below (plugin controllers require precompiled views).
    auth_controllers = [
        c for c in auth_controllers if c is not PluginLoginController
    ]
    auth_plugin = MountaineerPlugin(
        name="mountaineer-auth",
        controllers=auth_controllers,
        view_root=get_auth_view_path(""),
        build_config=BuildConfig(custom_builders=[PostCSSBundler()]),
    )
    controller.register(SsoLoginController(post_login_redirect="/dashboard"))
    # Signup as a plain controller → Mountaineer builds SSR from our
    # i18n-ized view (see auth.py view_path)
    controller.register(TenantSignupController())
    controller.register(auth_plugin)

    return controller
