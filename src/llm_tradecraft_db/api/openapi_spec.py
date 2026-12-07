"""The service's OpenAPI document, as the frontend's types are generated from it.

Write the file again after changing the API:

    uv run python -m llm_tradecraft_db.api.openapi_spec > frontend/openapi.json

The whole document, unlike `client_spec`, which cuts it down for the
command-line client. Keys are sorted so that the file changes only when the
API does.
"""

import json
import sys
from typing import Any


def text(document: dict[str, Any]) -> str:
    """The document as the stored file holds it."""
    return json.dumps(document, indent=1, sort_keys=True) + "\n"


if __name__ == "__main__":
    from llm_tradecraft_db.api.app import create_app

    # The application is built and not started, so no database is needed.
    sys.stdout.write(text(create_app().openapi()))
