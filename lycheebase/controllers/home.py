"""Root controller. The M0 scaffold landing page is gone — "/" now redirects
to the console dashboard (auth-protected, so guests bounce to the login page).
"""

from fastapi import status
from starlette.responses import RedirectResponse

from mountaineer import ControllerBase, Metadata, RenderBase


class HomeController(ControllerBase):
    """Root controller: 307 to the dashboard."""

    url = "/"
    view_path = "/app/home/page.tsx"

    def render(self) -> RenderBase:
        return RenderBase(
            metadata=Metadata(
                title="LycheeBase",
                explicit_response=RedirectResponse(
                    "/dashboard", status_code=status.HTTP_307_TEMPORARY_REDIRECT
                ),
            )
        )
