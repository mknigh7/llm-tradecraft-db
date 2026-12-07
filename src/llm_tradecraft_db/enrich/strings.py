"""Text a model wrote, made fit to store."""

from llm_tradecraft_db.ingest import text as text_rules


def cleaned(value: object, limit: int) -> str | None:
    """The text without characters that cannot be stored, or None when it
    is not text, is empty, or is longer than the limit."""
    if not isinstance(value, str):
        return None
    value = text_rules.clean(value).strip()
    return value if value and len(value) <= limit else None
