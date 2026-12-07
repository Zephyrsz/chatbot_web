#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/duplex.env}"
ACTION="${1:-start}"
PID_FILE="${PID_FILE:-$ROOT_DIR/duplex.pid}"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/duplex.log}"

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8020}"

usage() {
  cat <<EOF
Usage: $(basename "$0") {start|stop|restart|status}

Copy duplex.env.example to duplex.env and set DUPLEX_API_KEY first.
The page listens on ${HOST}:${PORT}. The browser talks only to this process;
the API key is added when this process dials DUPLEX_WSS_URL.
EOF
}

running_pid() {
  if [ -f "$PID_FILE" ]; then
    local pid
    pid="$(cat "$PID_FILE")"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      echo "$pid"
      return 0
    fi
  fi
  return 1
}

start() {
  if pid="$(running_pid)"; then
    echo "already running pid ${pid}"
    return 0
  fi
  if [ ! -d "$ROOT_DIR/node_modules/ws" ]; then
    npm install --prefix "$ROOT_DIR"
  fi
  mkdir -p "$LOG_DIR"
  (
    cd "$ROOT_DIR"
    nohup node server.mjs >> "$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
  )
  sleep 0.2
  if pid="$(running_pid)"; then
    echo "duplex ui pid ${pid}"
    echo "open http://${HOST}:${PORT}"
  else
    echo "failed to start, see $LOG_FILE" >&2
    return 1
  fi
}

stop() {
  if ! pid="$(running_pid)"; then
    rm -f "$PID_FILE"
    echo "stopped"
    return 0
  fi
  kill "$pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f "$PID_FILE"
      echo "stopped"
      return 0
    fi
    sleep 0.2
  done
  echo "process ${pid} did not exit" >&2
  return 1
}

status() {
  if pid="$(running_pid)"; then
    echo "running pid ${pid} on ${HOST}:${PORT}"
  else
    echo "stopped"
    return 1
  fi
}

case "$ACTION" in
  start) start ;;
  stop) stop ;;
  restart) stop || true; start ;;
  status) status ;;
  *) usage; exit 2 ;;
esac
