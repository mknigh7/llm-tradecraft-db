"""Keeping exception text out of the logs (design 8.4).

Exception text can hold request values, SQL parameters, and document
content, so the API and the job worker log exceptions by type and code
location only.
"""

import logging
import traceback
from collections.abc import Mapping
from typing import Any


def describe(error: BaseException) -> str:
    """An exception's type and where it was raised, without its text."""
    locations = "".join(traceback.format_tb(error.__traceback__)).rstrip()
    return f"{type(error).__qualname__}\n{locations}"


def log_safely(logger: logging.Logger, message: str, *args: object) -> None:
    """Log an error; a failure of the logging itself goes no further."""
    try:
        logger.error(message, *args)
    except Exception:  # noqa: BLE001, S110
        pass


_LIBRARY_LOGGERS = ("sqlalchemy", "psycopg")
_record_factory_installed = False


def quiet_library_logs() -> None:
    """Strip exception text from what the database libraries log.

    When cleaning up a connection fails, SQLAlchemy logs the failure with
    the exception that was being handled, whose text can hold a statement's
    parameters. Their records keep the message and lose the exception,
    which is replaced by its type.
    """
    global _record_factory_installed
    if _record_factory_installed:
        return
    make = logging.getLogRecordFactory()

    def factory(*args: Any, **kwargs: Any) -> logging.LogRecord:
        record = make(*args, **kwargs)
        if record.name.split(".")[0] in _LIBRARY_LOGGERS:
            _strip_exceptions(record)
        return record

    logging.setLogRecordFactory(factory)
    _record_factory_installed = True


def _without_exceptions(value: Any) -> Any:
    """The value with every exception in it replaced by its type name."""
    if isinstance(value, BaseException):
        return type(value).__qualname__
    if isinstance(value, Mapping):
        return {key: _without_exceptions(item) for key, item in value.items()}
    if isinstance(value, (tuple, list, set, frozenset)):
        return type(value)(_without_exceptions(item) for item in value)
    return value


def _strip_exceptions(record: logging.LogRecord) -> None:
    """Format the record's message now, with no exception text in it."""
    # Arguments first: formatting an exception argument is what would put
    # its text into the message.
    template = _without_exceptions(record.msg)
    try:
        arguments = _without_exceptions(record.args)
        message = str(template) % arguments if arguments else str(template)
    except Exception:  # noqa: BLE001
        # Never let a log call fail the database operation that made it.
        message = f"{template if isinstance(template, str) else '(message)'} (not formatted)"
    if record.exc_info and record.exc_info[0] is not None:
        message = f"{message} [{record.exc_info[0].__qualname__}]"
    record.msg = message
    record.args = None
    record.exc_info = None
    record.exc_text = None
    record.stack_info = None
