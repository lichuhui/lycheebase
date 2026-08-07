"""Home page controller.

Simple landing page for the LycheeBase admin console. Replaces the SnackBase
admin dashboard during the M0/M1 scaffold.
"""

from mountaineer import ControllerBase, RenderBase

from lycheebase.config import AppConfig, get_config


class HomeRender(RenderBase):
    app_name: str
    version: str


class HomeController(ControllerBase):
    """Root landing controller."""

    url = "/"
    view_path = "/app/home/page.tsx"

    def render(self) -> HomeRender:
        config = get_config()
        return HomeRender(app_name=config.APP_NAME, version=config.APP_VERSION)
