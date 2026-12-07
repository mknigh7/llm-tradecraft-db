"""What the command-line client needs to know of the API, taken from the
OpenAPI document (design 8.3).

The client package carries the result as a file and builds every request
from it, so a command cannot name an operation, a parameter, or a body
field the API does not have. Write the file again after the API changes:

    uv run python -m llm_tradecraft_db.api.client_spec > \\
        cli/src/llm_tradecraft_cli/operations.json
"""

import json
import sys
from typing import Any


def _resolve(schema: dict[str, Any], schemas: dict[str, Any]) -> dict[str, Any]:
    """The object schema behind a reference or an optional body."""
    if "$ref" in schema:
        return _resolve(schemas[schema["$ref"].rsplit("/", 1)[-1]], schemas)
    for option in schema.get("anyOf", []):
        if option.get("type") != "null":
            return _resolve(option, schemas)
    return schema


def build(document: dict[str, Any]) -> dict[str, Any]:
    schemas = document.get("components", {}).get("schemas", {})
    operations: dict[str, Any] = {}
    for path, methods in sorted(document["paths"].items()):
        for method, operation in sorted(methods.items()):
            entry: dict[str, Any] = {"method": method.upper(), "url": path}
            for place in ("path", "query", "header"):
                entry[place] = sorted(
                    parameter["name"]
                    for parameter in operation.get("parameters", [])
                    if parameter["in"] == place
                )
            content = operation.get("requestBody", {}).get("content", {})
            if "application/json" in content:
                schema = _resolve(content["application/json"]["schema"], schemas)
                entry["body"] = "json"
                entry["fields"] = sorted(schema.get("properties", {}))
            elif content:
                entry["body"] = "binary"
            else:
                entry["body"] = None
            responses = operation.get("responses", {})
            success = next((responses[code] for code in sorted(responses) if code[0] == "2"), {})
            entry["returns"] = (
                "json"
                if "application/json" in success.get("content", {})
                else "binary"
                if success.get("content")
                else None
            )
            operations[operation["operationId"]] = entry
    return {"api_version": document["info"]["version"], "operations": operations}


def text(document: dict[str, Any]) -> str:
    """The file's content."""
    return json.dumps(build(document), indent=1, sort_keys=True) + "\n"


if __name__ == "__main__":
    from llm_tradecraft_db.api.app import create_app

    sys.stdout.write(text(create_app().openapi()))
