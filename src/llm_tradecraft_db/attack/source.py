"""Where bundles come from: a local file, or the official ATT&CK repository."""

import json
import urllib.request
from pathlib import Path
from typing import Any

from llm_tradecraft_db.attack.bundle import VERSION_PATTERN, BundleError

BUNDLE_URL = (
    "https://raw.githubusercontent.com/mitre-attack/attack-stix-data/master/"
    "enterprise-attack/enterprise-attack-{version}.json"
)
# Bundles are about 55 MB at ATT&CK 20; anything far larger is not a bundle.
MAX_BUNDLE_BYTES = 256 * 1024 * 1024
DOWNLOAD_TIMEOUT_SECONDS = 120


def bundle_url(version: str) -> str:
    if not VERSION_PATTERN.match(version):
        raise BundleError(f"unusable release version {version!r}; expected a form like 16.1")
    return BUNDLE_URL.format(version=version)


def read_bundle(path: Path) -> Any:
    with path.open("rb") as handle:
        return _decode(handle.read(MAX_BUNDLE_BYTES + 1))


def download_bundle(version: str) -> Any:
    url = bundle_url(version)
    with urllib.request.urlopen(url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
        return _decode(response.read(MAX_BUNDLE_BYTES + 1))


def _decode(data: bytes) -> Any:
    if len(data) > MAX_BUNDLE_BYTES:
        raise BundleError("bundle is larger than the size limit")
    try:
        return json.loads(data)
    except ValueError as error:
        raise BundleError(f"bundle is not valid JSON: {error}") from error
