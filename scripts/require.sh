#!/usr/bin/env bash
# Fail fast, with an actionable message, when a prerequisite is missing.
# Usage: scripts/require.sh docker uv node npm
set -euo pipefail

for tool in "$@"; do
  case "$tool" in
    docker) url="https://docs.docker.com/get-docker/" ;;
    uv) url="https://docs.astral.sh/uv/getting-started/installation/" ;;
    node | npm) url="https://nodejs.org/ (LTS)" ;;
    *) url="" ;;
  esac
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "$tool is not installed. Install it: $url" >&2
    exit 1
  fi
  if [ "$tool" = docker ] && ! docker info >/dev/null 2>&1; then
    echo "Docker is not running. Start Docker Desktop and run \`make setup\` again." >&2
    exit 1
  fi
done
