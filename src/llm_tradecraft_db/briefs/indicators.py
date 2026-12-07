"""The indicator rule of a brief (design 9): no domains, IP addresses,
URLs, or email addresses, in plain or defanged form.

A brief is for emulation, so command lines, paths, and registry keys are
wanted, and an address in one is written as a placeholder such as
`<C2_HOST>`. The check is a set of patterns, not a parser: it is meant to
catch what a model copies from a report, and it errs toward letting a file
name through over refusing a brief for one.
"""

import ipaddress
import re

# A dot as written, or as reports defang it.
_DOT = r"(?:\.|\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\))"
_AT = r"(?:@|\[@\]|\[at\]|\(at\))"

# A scheme, plain or defanged, followed by a host. A placeholder for the
# host (`http://<C2_HOST>/a`) is not an indicator.
_URL = re.compile(
    r"\b(?:h(?:tt|xx)ps?|s?ftp|wss?|ldaps?|smb|file|tcp|udp)\s?(?:\[:\]|:)\s?(?://|\[//\]|\[/\]\[/\])"
    r"\s?\[?[a-z0-9]",
    re.IGNORECASE,
)
_IPV4 = re.compile(
    rf"(?<![\w.])(\d{{1,3}}){_DOT}(\d{{1,3}}){_DOT}(\d{{1,3}}){_DOT}(\d{{1,3}})(?!\w|\.\d)"
)
_IPV6 = re.compile(r"(?<![\w:])[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?![\w:])", re.IGNORECASE)
_EMAIL = re.compile(rf"[\w.+-]+{_AT}[a-z0-9-]+(?:{_DOT}[a-z0-9-]+)+", re.IGNORECASE)

# Endings a domain is recognized by. Left out on purpose are the ones that
# are also common file extensions or words in code and prose (`sh`, `py`,
# `pl`, `rs`, `md`, `zip`, `so`, `cc`, `app`, `io`, `me`, `in`, `at`, `top`,
# `link`, `store`, `dev`).
_TLDS = (
    "com|net|org|info|biz|edu|gov|mil|onion|xyz|online|cloud|tech|icu|vip"
    "|ru|cn|su|ua|kz|ir|kp|kr|jp|pk|bd|vn|th|sg|hk|tw|br|mx|ar|cl|co|uk|de|fr|nl|es|pt"
    "|ch|se|fi|dk|cz|ro|hu|gr|tr|il|sa|ae|eg|za|ng|ke|au|nz|ca|eu|tk|ml|ga|cf|gq|pw|ws|tv"
)
# The ending is matched in lower case only: `System.Net` and `ASP.NET` are
# not domains. Not part of a path, a longer dotted name, or a file name
# with a further extension.
_DOMAIN = re.compile(
    rf"(?<![\w.\\/@$%-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?{_DOT})+"
    rf"(?:{_TLDS})(?![\w-]|\.\w|\\|\()"
)

# Addresses that name no one's infrastructure.
_HARMLESS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("0.0.0.0/32"),
    ipaddress.ip_network("255.0.0.0/8"),
)


def _is_ipv4(match: re.Match[str]) -> bool:
    parts = [int(part) for part in match.groups()]
    if any(part > 255 for part in parts):
        return False
    address = ipaddress.ip_address(".".join(str(part) for part in parts))
    return not any(address in network for network in _HARMLESS)


def _is_ipv6(match: re.Match[str]) -> bool:
    text = match.group()
    # Without `::` only the full form counts: `12:30:45` is a time.
    if "::" not in text and text.count(":") != 7:
        return False
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return False
    return not (address.is_loopback or address.is_unspecified)


def find(text: str) -> dict[str, int]:
    """How many network indicators of each kind the text has. Empty when
    it has none."""
    counts = {
        "url": len(_URL.findall(text)),
        "email": len(_EMAIL.findall(text)),
        "ip_address": sum(_is_ipv4(match) for match in _IPV4.finditer(text))
        + sum(_is_ipv6(match) for match in _IPV6.finditer(text)),
        "domain": len(_DOMAIN.findall(text)),
    }
    return {kind: count for kind, count in counts.items() if count}
