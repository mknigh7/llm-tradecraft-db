#!/bin/sh
# Starts the proxy (deploy/proxy.Dockerfile). Before it does, it looks for
# the certificate and key that compose.yaml mounts when TLS_CERT_FILE and
# TLS_KEY_FILE of .env name them, and tells deploy/Caddyfile what it found:
#
#   both      the site is served with that certificate (SITE_TLS), and no
#             certificate is asked of any authority, whatever the site's
#             name (SITE_AUTO_HTTPS): a certificate for another name is a
#             failed handshake, not a request to a public authority;
#   neither   nothing is set, and the proxy behaves as it does without
#             this script;
#   one       the proxy does not start.
#
# A file that is not named is mounted empty.
set -eu

cert=/certs/cert.pem
key=/certs/key.pem

if [ -s "$cert" ] && [ -s "$key" ]; then
    export SITE_TLS="tls $cert $key"
    export SITE_AUTO_HTTPS="auto_https disable_certs"
elif [ -s "$cert" ] || [ -s "$key" ]; then
    echo "The proxy needs both TLS_CERT_FILE and TLS_KEY_FILE, or neither:" \
        "one of the two is missing or empty. Not started." >&2
    exit 1
fi

exec "$@"
