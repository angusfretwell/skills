#!/usr/bin/env bash
set -euo pipefail

page=$(realpath "$1")
output=$(realpath -m "$2")
session="diagram-$$"
browser() { agent-browser --session "$session" "$@"; }
trap 'browser close >/dev/null' EXIT

port=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$(dirname "$page")" >/dev/null 2>&1 &
server=$!
trap 'browser close >/dev/null; kill "$server"' EXIT

browser set viewport 2400 1600 "${SCALE:-2}" >/dev/null
browser open "http://127.0.0.1:$port/$(basename "$page")" >/dev/null
browser wait --fn 'window.diagramProblems !== undefined' >/dev/null
browser screenshot .diagram "$output" >/dev/null
browser eval 'window.diagramProblems.join("\n") || "No problems found"'
