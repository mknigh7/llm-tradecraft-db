"""The text rules of design 6.10.

Line numbers are citation coordinates, so there is one definition of a
line: the text between `\\n` characters. Nothing else in the text may act
as a line end, and analysts copy commands out of it, so it is otherwise
left alone: converter output is cleaned once, and what an operator saves
is checked, not rewritten.
"""

import re
import unicodedata

MAX_BYTES = 2 * 1024 * 1024
MAX_LINES = 50_000

# What Python's `splitlines` treats as a line end besides \n, \r, and \r\n.
_OTHER_LINE_ENDS = "\x0b\x0c\x1c\x1d\x1e\x85  "
_TO_SPACE = {ord(character): " " for character in _OTHER_LINE_ENDS}
# An image reference: `![caption](address)`, the address optionally in
# angle brackets or followed by a quoted title. The caption may hold
# backslash-escaped brackets, as the converters write them, and the address
# one level of balanced parentheses. Each part stops at the character that
# could start the next reference, so a text of unfinished references is
# scanned once, not once per reference.
IMAGE_REFERENCE = re.compile(
    r"""(?<!\\)!\[((?:\\.|[^\]\[\\])*)\]"""
    r"""\(\s*(<[^<>\s]*>|(?:[^\s()<>]|\([^\s()]*\))+)(?:\s+"[^"]*")?\s*\)"""
)


class TextError(ValueError):
    """Text that breaks the rules. `line` counts from 1, when one line is at fault."""

    def __init__(self, problem: str, line: int | None = None) -> None:
        super().__init__(problem)
        self.problem = problem
        self.line = line


def _disallowed(character: str) -> bool:
    if character in "\n\t":
        return False
    # Cc: the control characters. Cs: half of a surrogate pair, which cannot
    # be stored. The two separators are line ends to `splitlines`.
    return unicodedata.category(character) in ("Cc", "Cs") or character in "  "


def unify_newlines(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n")


def clean(text: str) -> str:
    """Make converter output meet the rules. The original bytes are kept elsewhere."""
    text = unify_newlines(text).translate(_TO_SPACE)
    return "".join(character for character in text if not _disallowed(character))


def lines(text: str) -> list[str]:
    """The lines of a text, as every citation counts them."""
    return text.split("\n")


def is_empty(text: str) -> bool:
    """Whether nothing is left once figure references and whitespace are taken out."""
    return not IMAGE_REFERENCE.sub("", text).strip()


def check(text: str) -> None:
    """Raise TextError unless the text can be stored as a draft or confirmed."""
    if len(text.encode("utf-8", "surrogatepass")) > MAX_BYTES:
        raise TextError("The text is larger than the 2 MiB limit.")
    numbered = lines(text)
    if len(numbered) > MAX_LINES:
        raise TextError(f"The text has more than {MAX_LINES} lines.")
    for number, line in enumerate(numbered, start=1):
        if any(_disallowed(character) for character in line):
            raise TextError(
                "A line contains a control character or line separator that is not allowed.",
                line=number,
            )
    if is_empty(text):
        raise TextError("The text is empty.")
