#!/usr/bin/env sh
set -e
# HA-basimagen lägger SUPERVISOR_TOKEN här; läs in den om den inte redan finns.
for d in /run/s6/container_environment /var/run/s6/container_environment; do
  if [ -z "${SUPERVISOR_TOKEN:-}" ] && [ -f "$d/SUPERVISOR_TOKEN" ]; then
    SUPERVISOR_TOKEN="$(cat "$d/SUPERVISOR_TOKEN")"
    export SUPERVISOR_TOKEN
  fi
done
exec python3 /app/server.py
