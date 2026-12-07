"""Splitting a report's confirmed text into sections for search (design 7.1).

A section is a heading and the text under it, cut into pieces when it is
long. Each piece keeps the line range it covers, in the line numbers every
citation uses, so a search hit points back into the report.
"""

import re
from dataclasses import dataclass

from llm_tradecraft_db.ingest import text as text_rules

# The most text in one section, so a hit is a passage and not a chapter.
# A single line longer than this is a section of its own.
MAX_CHARACTERS = 4000
MAX_HEADING_CHARACTERS = 300
# A text with more headings than this is cut by size alone.
MAX_SECTIONS = 2000

_HEADING = re.compile(r"^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")

Numbered = list[tuple[int, str]]


@dataclass(frozen=True)
class Section:
    heading: str | None
    # Line numbers count from 1. The range covers the text, and the heading
    # line too when the section is the first piece under it.
    start_line: int
    end_line: int
    text: str


def _trimmed(lines: Numbered) -> Numbered:
    """Without the blank lines at either end."""
    first = next((at for at, (_, line) in enumerate(lines) if line.strip()), len(lines))
    last = next((at for at in range(len(lines), 0, -1) if lines[at - 1][1].strip()), 0)
    return lines[first:last]


def _pieces(body: Numbered) -> list[Numbered]:
    """The lines in runs of at most MAX_CHARACTERS, ending at a blank line
    where there is one."""
    pieces: list[Numbered] = []
    current: Numbered = []
    size = 0
    for number, line in body:
        while current and size + len(line) + 1 > MAX_CHARACTERS:
            blank = max((at for at, (_, text) in enumerate(current) if not text.strip()), default=0)
            if blank:
                pieces.append(current[:blank])
                current = current[blank + 1 :]
            else:
                pieces.append(current)
                current = []
            size = sum(len(text) + 1 for _, text in current)
        current.append((number, line))
        size += len(line) + 1
    pieces.append(current)
    return [piece for piece in map(_trimmed, pieces) if piece]


def _blocks(lines: list[str], headings: bool) -> list[tuple[str | None, int | None, Numbered]]:
    """The text as (heading, heading line, lines under it). A `#` line in a
    fenced code block is a comment, not a heading."""
    blocks: list[tuple[str | None, int | None, Numbered]] = [(None, None, [])]
    # The fence that opened the code block the line is in, if it is in one.
    # Only a fence of the same character, at least as long, closes it.
    fence = ""
    for number, line in enumerate(lines, start=1):
        found = _FENCE.match(line)
        if found and not fence:
            fence = found[1]
        elif found and found[1].startswith(fence) and not line[found.end() :].strip():
            fence = ""
        heading = _HEADING.match(line) if headings and not fence else None
        if heading:
            blocks.append((heading[1][:MAX_HEADING_CHARACTERS], number, []))
        else:
            blocks[-1][2].append((number, line))
    return blocks


def split(markdown: str, headings: bool = True) -> list[Section]:
    sections: list[Section] = []
    for heading, heading_line, body in _blocks(text_rules.lines(markdown), headings):
        # A heading with nothing under it, such as one directly above a
        # sub-heading, is not a section.
        for position, piece in enumerate(_pieces(body)):
            sections.append(
                Section(
                    heading=heading,
                    start_line=heading_line if heading_line and position == 0 else piece[0][0],
                    end_line=piece[-1][0],
                    text="\n".join(line for _, line in piece),
                )
            )
    if headings and len(sections) > MAX_SECTIONS:
        return split(markdown, headings=False)
    return sections
