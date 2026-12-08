"""The proxy's certificate from files (deploy/Caddyfile, compose.yaml).

A throwaway authority signs a certificate for a host name, and the proxy,
in a container of its own, serves HTTPS with it. Skipped where there is
no Docker or no openssl.
"""

import http.client
import json
import shutil
import socket
import ssl
import subprocess
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
HOST = "tradecraft.test"
ENTRYPOINT = ROOT / "deploy" / "proxy-entrypoint.sh"
CADDY = ("caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile")


def sh(*command: str, **options) -> subprocess.CompletedProcess[str]:
    return subprocess.run(command, check=False, capture_output=True, text=True, **options)


@pytest.fixture(scope="module")
def docker() -> None:
    if shutil.which("docker") is None or shutil.which("openssl") is None:
        pytest.skip("docker or openssl is not installed")
    if sh("docker", "info", timeout=30).returncode != 0:
        pytest.skip("docker is not running")


@pytest.fixture(scope="module")
def issued(docker: None, tmp_path_factory: pytest.TempPathFactory) -> Path:
    """A folder with an authority (ca.pem), and a certificate for HOST
    signed by it (cert.pem, key.pem), and a page to serve (app/)."""
    folder = tmp_path_factory.mktemp("certs")

    def openssl(*arguments: str) -> None:
        done = sh("openssl", *arguments, cwd=folder, timeout=60)
        assert done.returncode == 0, done.stderr

    openssl(
        *("req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"),
        *("-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2"),
        *("-subj", "/CN=Throwaway test authority"),
        *("-addext", "basicConstraints=critical,CA:TRUE"),
        *("-addext", "keyUsage=critical,keyCertSign"),
    )
    openssl(
        *("req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes"),
        *("-keyout", "key.pem", "-out", "request.pem", "-subj", f"/CN={HOST}"),
    )
    (folder / "extensions").write_text(f"subjectAltName=DNS:{HOST}\n")
    openssl(
        *("x509", "-req", "-in", "request.pem", "-CA", "ca.pem", "-CAkey", "ca.key"),
        *("-CAcreateserial", "-out", "cert.pem", "-days", "2", "-extfile", "extensions"),
    )
    # The container's root has no capability to pass permissions by.
    (folder / "key.pem").chmod(0o644)
    (folder / "app").mkdir()
    (folder / "app" / "index.html").write_text("<!doctype html><title>the application</title>")
    return folder


def free_port() -> int:
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


@pytest.fixture(scope="module")
def proxy(issued: Path) -> Iterator[int]:
    """The proxy with the certificate, as compose.yaml starts it for
    SITE_ADDRESS=HOST. Yields the port of the host its 443 is on."""
    name = f"ltdb-test-proxy-{uuid.uuid4().hex[:10]}"
    port = free_port()
    started = sh(
        *("docker", "run", "--detach", "--rm", "--name", name),
        *("--cap-drop", "ALL", "--cap-add", "NET_BIND_SERVICE"),
        *("--security-opt", "no-new-privileges:true"),
        *("-e", f"SITE_ADDRESS={HOST}"),
        # Nothing listens there: the API's paths answer 502.
        *("-e", "API_UPSTREAM=127.0.0.1:9"),
        *("-v", f"{ROOT / 'deploy' / 'Caddyfile'}:/etc/caddy/Caddyfile:ro"),
        # The stock image with the entrypoint of the proxy's own.
        *("-v", f"{ENTRYPOINT}:/entrypoint.sh:ro", "--entrypoint", "/entrypoint.sh"),
        *("-v", f"{issued / 'cert.pem'}:/certs/cert.pem:ro"),
        *("-v", f"{issued / 'key.pem'}:/certs/key.pem:ro"),
        *("-v", f"{issued / 'app'}:/srv/app:ro"),
        *("-p", f"127.0.0.1:{port}:443"),
        "caddy:2-alpine",
        *CADDY,
        timeout=120,
    )
    assert started.returncode == 0, started.stderr
    try:
        deadline = time.monotonic() + 30
        while True:
            try:
                # The port is the host's at once; the server behind it is not.
                fetch(port, trusting(issued / "ca.pem"))
                break
            except OSError:
                if time.monotonic() > deadline:
                    logs = sh("docker", "logs", name, timeout=30)
                    pytest.fail(f"the proxy did not start:\n{logs.stderr[-2000:]}")
                time.sleep(0.3)
        yield port
    finally:
        sh("docker", "rm", "--force", name, timeout=60)


def trusting(authority: Path | None) -> ssl.SSLContext:
    context = ssl.create_default_context()
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    if authority is not None:
        context.load_verify_locations(authority)
    return context


def fetch(port: int, context: ssl.SSLContext, path: str = "/app/") -> http.client.HTTPResponse:
    """GET the path from the proxy as HOST, which is this host's port."""
    plain = socket.create_connection(("127.0.0.1", port), timeout=10)
    try:
        connection = http.client.HTTPSConnection(HOST, port, context=context, timeout=10)
        # The certificate is checked here, against HOST.
        connection.sock = context.wrap_socket(plain, server_hostname=HOST)
    except BaseException:
        plain.close()
        raise
    connection.request("GET", path)
    return connection.getresponse()


def test_the_site_is_served_with_the_certificate_of_the_files(proxy: int, issued: Path) -> None:
    answer = fetch(proxy, trusting(issued / "ca.pem"))
    assert answer.status == 200
    assert b"the application" in answer.read()
    assert answer.headers["Strict-Transport-Security"] == "max-age=31536000"
    assert "default-src 'none'" in answer.headers["Content-Security-Policy"]


def test_a_client_that_does_not_trust_the_authority_refuses_it(proxy: int) -> None:
    with pytest.raises(ssl.SSLCertVerificationError):
        fetch(proxy, trusting(None))


def test_the_apis_paths_go_to_the_api_over_the_same_certificate(proxy: int, issued: Path) -> None:
    # Passed on, to an address where nothing listens.
    assert fetch(proxy, trusting(issued / "ca.pem"), "/health").status == 502


def adapted(issued: Path, *mounts: str, site: str = HOST) -> subprocess.CompletedProcess[str]:
    """What the proxy's configuration comes to with these files mounted."""
    volumes = [option for name in mounts for option in ("-v", f"{issued / name}:/certs/{name}:ro")]
    return sh(
        *("docker", "run", "--rm", "-e", f"SITE_ADDRESS={site}"),
        *("-v", f"{ROOT / 'deploy' / 'Caddyfile'}:/etc/caddy/Caddyfile:ro"),
        *("-v", f"{ENTRYPOINT}:/entrypoint.sh:ro", "--entrypoint", "/entrypoint.sh"),
        *volumes,
        "caddy:2-alpine",
        *("caddy", "adapt", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"),
        timeout=120,
    )


def test_no_authority_is_asked_once_the_files_are_there_whatever_the_name(issued: Path) -> None:
    done = adapted(issued, "cert.pem", "key.pem", site="another-name.test")
    assert done.returncode == 0, done.stderr
    http = json.loads(done.stdout)["apps"]["http"]["servers"]["srv0"]
    assert http["automatic_https"] == {"disable_certificates": True}
    assert '"/certs/cert.pem"' in done.stdout

    # Without the files, as before: a host name's certificate is Caddy's to get.
    done = adapted(issued)
    assert done.returncode == 0, done.stderr
    assert "automatic_https" not in done.stdout
    assert "/certs/" not in done.stdout


@pytest.mark.parametrize("only", ["cert.pem", "key.pem"])
def test_one_file_without_the_other_does_not_start(issued: Path, only: str) -> None:
    done = adapted(issued, only)
    assert done.returncode == 1
    assert "both TLS_CERT_FILE and TLS_KEY_FILE" in done.stderr
    assert done.stdout == ""


def composed(**settings: str) -> dict:
    environment = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/nonexistent", **settings}
    done = sh(
        *("docker", "compose", "--env-file", "/dev/null", "--profile", "frontend"),
        *("config", "--format", "json"),
        cwd=ROOT,
        env=environment,
        timeout=60,
    )
    assert done.returncode == 0, done.stderr
    return json.loads(done.stdout)["services"]["proxy"]


def test_compose_mounts_the_files_that_are_named_and_empty_ones_otherwise(docker: None) -> None:
    without = composed()
    assert {volume["source"] for volume in without["volumes"]} == {"/dev/null"}
    # Port 8080 on loopback, and for 443 whatever port is free there.
    assert {(port["host_ip"], port.get("published", "")) for port in without["ports"]} == {
        ("127.0.0.1", "8080"),
        ("127.0.0.1", ""),
    }

    given = composed(
        TLS_CERT_FILE="/etc/ltdb/cert.pem",
        TLS_KEY_FILE="/etc/ltdb/key.pem",
        PROXY_HTTPS_BIND="0.0.0.0",
        PROXY_HTTPS_PORT="443",
    )
    assert {(volume["source"], volume["target"]) for volume in given["volumes"]} == {
        ("/etc/ltdb/cert.pem", "/certs/cert.pem"),
        ("/etc/ltdb/key.pem", "/certs/key.pem"),
    }
    assert ("0.0.0.0", "443") in {(port["host_ip"], port["published"]) for port in given["ports"]}
    assert all(volume["read_only"] for volume in given["volumes"])
