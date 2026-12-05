#!/bin/sh
# Self-signed certificate for trying production locally: infra/certs/tls.crt and tls.key.
# Usage: sh infra/certs/generate-self-signed.sh [host]   (default: localhost)
# Browsers warn about it; for a real domain put a certificate from Let's Encrypt or your CA
# at the same paths.
set -eu
HOST="${1:-localhost}"
DIR="$(cd "$(dirname "$0")" && pwd)"
# openssl runs in a container, so nothing needs to be installed on the host
MSYS_NO_PATHCONV=1 docker run --rm -v "$DIR:/certs" alpine:3.20 sh -c "
  apk add --no-cache openssl >/dev/null &&
  openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
    -keyout /certs/tls.key -out /certs/tls.crt \
    -subj '/CN=$HOST' -addext 'subjectAltName=DNS:$HOST,DNS:localhost,IP:127.0.0.1' &&
  chmod 644 /certs/tls.crt /certs/tls.key"
echo "Written $DIR/tls.crt and $DIR/tls.key for $HOST"
