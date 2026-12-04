#!/usr/bin/env bash
set -euo pipefail
source "$HATCH_HOOK_RUNTIME"

# The setup prompt replaces this with the public Worker URL. This hook has no credentials.
wake_url='__MUSE_WAKE_URL__'
state_dir="$HOME/hooks/state/mcp-events"
umask 077

if ! mkdir -p "$state_dir" || ! body=$(mktemp "$state_dir/response.XXXXXX"); then
    silent "MCP Events hook state is unavailable"
    exit 0
fi
trap 'rm -f "$body"' EXIT

if ! status=$(curl --disable --silent --proto '=https' --max-time 22 --max-filesize 1024 \
    --get --data-urlencode "wait=${MUSE_WAKE_WAIT:-15}" --output "$body" --write-out '%{http_code}' -- "$wake_url"); then
    silent "MCP Events signal check failed"
    exit 0
fi

case "$status" in
    204)
        silent "No MCP Events wake signal"
        exit 0
        ;;
    200) ;;
    *)
        silent "MCP Events signal endpoint returned HTTP $status"
        exit 0
        ;;
esac

if ! signal=$(jq -er -s 'select(length == 1) | .[0] | select(type == "object" and keys == ["signal"]) |
    .signal | select(type == "string" and test("^[0-9a-f]{32}$"))' "$body"); then
    silent "MCP Events signal response was invalid"
    exit 0
fi

if [[ "${HATCH_HOOK_DRY_RUN:-0}" != 1 ]]; then
    if ! mkdir "$state_dir/$signal" 2>/dev/null; then
        if [[ -d "$state_dir/$signal" ]]; then
            silent "MCP Events wake signal was already seen"
        else
            silent "MCP Events hook could not store the wake signal"
        fi
        exit 0
    fi
    find "$state_dir" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rmdir {} + 2>/dev/null || true
fi

wake "MCP Events batch is ready" "$(jq -cn --arg signal "$signal" '{signal: $signal}')"
