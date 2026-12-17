"""Entry point: ``uvicorn studio.main:app``."""

import logging
import sys

from studio.app import create_app
from studio.config import load_settings

# The Studio's own lines (a notice at start, a warning about its configuration) beside uvicorn's, in its style.
_handler = logging.StreamHandler(sys.stderr)
_handler.setFormatter(logging.Formatter("%(levelname)-9s %(message)s"))
_studio = logging.getLogger("studio")
_studio.addHandler(_handler)
_studio.setLevel(logging.INFO)
_studio.propagate = False

app = create_app(load_settings())
