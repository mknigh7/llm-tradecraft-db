# Playwright's container with Edge added, so that the browser check does
# not download Edge on every run. Built by scripts/e2e.sh; the version is
# that of @playwright/test in package.json.
ARG PLAYWRIGHT_VERSION
FROM mcr.microsoft.com/playwright:v${PLAYWRIGHT_VERSION}-noble
ARG PLAYWRIGHT_VERSION
RUN npx --yes playwright@${PLAYWRIGHT_VERSION} install msedge
