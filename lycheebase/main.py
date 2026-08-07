"""ASGI entrypoint for LycheeBase.

Exposes the Mountaineer ``AppController.app`` as ``app`` so uvicorn / gunicorn
can serve it directly.
"""

from lycheebase.app import create_app

controller = create_app()
app = controller.app
