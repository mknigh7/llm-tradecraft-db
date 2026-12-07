#!/bin/env bash
# Makes every container again, the frontend's proxy and the backup service
# included, from the images that exist. Unlike `docker compose restart`,
# this takes up a changed `.env` or `compose.yaml` and starts a service
# that has no container yet. An image that exists is not built again:
# `rebuild.sh` does that. The backup service dumps only when the newest
# dump is older than its interval, so making it again makes no dump.
docker compose --profile frontend up -d --force-recreate
