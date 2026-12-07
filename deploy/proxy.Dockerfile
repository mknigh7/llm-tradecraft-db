# The reverse proxy with the frontend built into it (compose.yaml, the
# `proxy` service). Build context is the repository root; what it takes
# from there is in proxy.Dockerfile.dockerignore.
#
# The host needs Docker and nothing else: Node is here, for the build
# alone, and is not in the image that runs.
FROM node:24-alpine AS build

WORKDIR /frontend
# Dependencies first, so they are installed again only when the lock file
# changes. The registry is npm's unless NPM_CONFIG_REGISTRY names another
# (compose.yaml passes it on from .env).
ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
RUN npm run build

FROM caddy:2-alpine

COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /frontend/dist /srv/app
COPY deploy/proxy-entrypoint.sh /usr/local/bin/proxy-entrypoint.sh

# Looks for a certificate from files, then starts Caddy as its own image does.
ENTRYPOINT ["/usr/local/bin/proxy-entrypoint.sh"]
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
