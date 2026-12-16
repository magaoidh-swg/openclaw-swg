"""Entry point: ``uvicorn studio.main:app``."""

from studio.app import create_app
from studio.config import load_settings

app = create_app(load_settings())
