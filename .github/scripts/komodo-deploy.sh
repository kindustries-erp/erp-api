#!/usr/bin/env bash
# Pull + deploy a Komodo stack, fail when Komodo fails, and confirm the new image is running.
# Usage: komodo-deploy.sh <stack> <service> <expected-image>
# Env:   KOMODO_URL, KOMODO_API_KEY, KOMODO_API_SECRET
set -euo pipefail

stack="${1:?stack is required}"
service="${2:?service is required}"
expected_image="${3:?expected image is required}"

POLL_INTERVAL="${POLL_INTERVAL:-5}"
POLL_ATTEMPTS="${POLL_ATTEMPTS:-120}"   # per operation: 10 minutes
BUSY_ATTEMPTS="${BUSY_ATTEMPTS:-12}"
VERIFY_ATTEMPTS="${VERIFY_ATTEMPTS:-36}"

call() {
  curl --fail-with-body --silent --show-error --connect-timeout 10 --max-time 60 \
    -X POST "$KOMODO_URL$1" \
    -H "X-Api-Key: $KOMODO_API_KEY" -H "X-Api-Secret: $KOMODO_API_SECRET" \
    -H 'Content-Type: application/json' --data "$2"
}

is_busy() { [[ "$1" == *"Resource is busy"* || "$1" == *"Stack busy"* ]]; }

# Returns 0 on success, 2 when Komodo is busy (retryable), 1 on any other failure.
run_once() {
  local op="$1" resp id state errors
  if ! resp="$(call "/execute/$op" "$(jq -nc --arg stack "$stack" '{stack:$stack}')" 2>&1)"; then
    is_busy "$resp" && return 2
    echo "::error::$op request failed for $stack: $resp"
    return 1
  fi

  id="$(jq -r '._id."$oid" // .id // empty' <<<"$resp" 2>/dev/null || true)"
  if [ -z "$id" ]; then
    is_busy "$resp" && return 2
    echo "::error::$op for $stack returned no update id: $resp"
    return 1
  fi

  for _ in $(seq 1 "$POLL_ATTEMPTS"); do
    state="$(call /read/GetUpdate "$(jq -nc --arg id "$id" '{id:$id}')" || true)"
    if [ "$(jq -r '.status // empty' <<<"$state" 2>/dev/null || true)" = Complete ]; then
      [ "$(jq -r '.success' <<<"$state")" = true ] && return 0
      errors="$(jq -r '[.logs[]? | select(.success == false) | "\(.stage): \(.stderr)"] | join("\n")' <<<"$state")"
      is_busy "$errors" && return 2
      echo "::error::$op failed for $stack"
      printf '%s\n' "$errors"
      return 1
    fi
    sleep "$POLL_INTERVAL"
  done

  echo "::error::$op for $stack did not finish after $POLL_ATTEMPTS checks (update $id)"
  return 1
}

run() {
  local op="$1" attempt rc
  for attempt in $(seq 1 "$BUSY_ATTEMPTS"); do
    echo "$op $stack (attempt $attempt/$BUSY_ATTEMPTS)"
    rc=0
    run_once "$op" || rc=$?
    [ "$rc" = 0 ] && return 0
    [ "$rc" = 2 ] || return 1
    echo "::warning::$stack is busy on $op. Waiting before retry..."
    sleep "$((POLL_INTERVAL * 2))"
  done
  echo "::error::$stack remained busy on $op after $BUSY_ATTEMPTS attempts"
  return 1
}

# A 200 from the endpoint can come from the previous container, so check the image itself.
verify_image() {
  local attempt services actual=""
  for attempt in $(seq 1 "$VERIFY_ATTEMPTS"); do
    services="$(call /read/ListStackServices "$(jq -nc --arg stack "$stack" '{stack:$stack}')" || true)"
    actual="$(jq -r --arg s "$service" \
      '.[] | select(.service == $s) | "\(.container.image // "none") \(.container.state // "missing")"' \
      <<<"$services" 2>/dev/null || true)"
    if [ "$actual" = "$expected_image running" ]; then
      echo "$stack/$service is running $expected_image"
      return 0
    fi
    echo "Waiting for $expected_image ($attempt/$VERIFY_ATTEMPTS), current: ${actual:-unknown}"
    sleep "$POLL_INTERVAL"
  done
  echo "::error::$stack/$service is not running $expected_image (current: ${actual:-unknown})"
  return 1
}

run PullStack
run DeployStack
verify_image
