#!/bin/env bash
# Builds the images again and makes their containers again from them: the
# API, the worker and the scheduler, and the frontend's proxy, whose image
# has the frontend built into it (deploy/proxy.Dockerfile; no `npm run
# build` on the host is needed). The backup service is made again only
# when its settings have changed.
#
# When the new code has a migration, use deploy/upgrade.sh instead: it
# builds as this does, and stops the application, dumps the database,
# migrates it and puts the application's role right before it starts the
# services. By hand, the same two commands are
#   docker compose run --rm admin db migrate    (stop the API and the
#                                                workers first)
#   docker compose run --rm admin db app-role   the first time, after a
#                                                restore, and after a change
#                                                of APP_DATABASE_PASSWORD
# The admin command's image too, which no container of `up` uses.
docker compose --profile admin build admin &&
    docker compose --profile frontend up -d --build api worker scheduler proxy backup
