#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT_DIR/duplex.env}"
DOUBAO_CFG="${DOUBAO_CFG:-$ROOT_DIR/../doubao.cfg}"
QWEN_CFG="${QWEN_CFG:-$ROOT_DIR/../qwen.cfg}"
LINGX_CFG="${LINGX_CFG:-$ROOT_DIR/../lingx.cfg}"
ACTION="${1:-start}"
PID_FILE="${PID_FILE:-$ROOT_DIR/duplex.pid}"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/duplex.log}"

usage() {
  echo "Usage: $(basename "$0") {start|stop|restart|status}"
  echo "Keys are loaded from ../doubao.cfg, ../qwen.cfg and ../lingx.cfg by default."
}

cfg_value() {
  awk -v key="$2" '
    $0 ~ ("^[[:space:]]*" key "[[:space:]]*=") {
      value = substr($0, index($0, "=") + 1)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", value)
      quote = substr(value, 1, 1)
      if (length(value) >= 2 && (quote == sprintf("%c", 34) || quote == sprintf("%c", 39)) &&
          substr(value, length(value), 1) == quote)
        value = substr(value, 2, length(value) - 2)
    }
    END { if (value != "") print value }
  ' "$1"
}

load_config() {
  if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    source "$ENV_FILE"
    set +a
  fi

  if [ -f "$DOUBAO_CFG" ]; then
    DUPLEX_API_KEY="$(cfg_value "$DOUBAO_CFG" doubao_key)"
    local speaker
    speaker="$(cfg_value "$DOUBAO_CFG" voice_id)"
    if [ -n "$speaker" ]; then
      export DUPLEX_SPEAKER="$speaker"
    fi
  fi
  if [ -f "$QWEN_CFG" ]; then
    QWEN_API_KEY="$(cfg_value "$QWEN_CFG" qwen_key)"
  fi
  if [ -f "$LINGX_CFG" ]; then
    export LINGX_API_KEY="$(cfg_value "$LINGX_CFG" lingx_key)"
  fi
  export QWEN_API_KEY="${QWEN_API_KEY:-${DASHSCOPE_API_KEY:-}}"
  if [ -z "${DUPLEX_API_KEY:-}$QWEN_API_KEY${LINGX_API_KEY:-}" ]; then
    echo "No provider key configured. Check $DOUBAO_CFG, $QWEN_CFG and $LINGX_CFG." >&2
    return 1
  fi
  export DUPLEX_API_KEY
  export LINGX_API_KEY
  export HOST="${HOST:-127.0.0.1}"
  export PORT="${PORT:-8020}"
}

is_webui_pid() {
  local command
  [[ "$1" =~ ^[1-9][0-9]*$ ]] || return 1
  command="$(ps -ww -p "$1" -o args= 2>/dev/null)" || return 1
  [ "$command" = "node $ROOT_DIR/server.mjs" ]
}

running_pid() {
  if [ -f "$PID_FILE" ]; then
    local pid
    pid="$(cat "$PID_FILE")"
    if is_webui_pid "$pid"; then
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
  load_config
  if [ ! -f "$ROOT_DIR/node_modules/ws/package.json" ]; then
    npm ci --prefix "$ROOT_DIR"
  fi
  mkdir -p "$(dirname "$LOG_FILE")"
  : > "$LOG_FILE"
  (
    cd "$ROOT_DIR"
    nohup node "$ROOT_DIR/server.mjs" </dev/null >>"$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
  )

  local attempt url
  for ((attempt = 0; attempt < 100; attempt++)); do
    url="$(sed -n 's/^Duplex UI ready on //p' "$LOG_FILE")"
    if [ -n "$url" ] && pid="$(running_pid)"; then
      echo "WebUI running (PID $pid)"
      echo "Open $url"
      return 0
    fi
    sleep 0.1
    if ! kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
      break
    fi
  done
  if pid="$(running_pid)"; then
    stop
  else
    rm -f "$PID_FILE"
  fi
  echo "WebUI failed to start. See $LOG_FILE" >&2
  return 1
}

stop() {
  if ! pid="$(running_pid)"; then
    rm -f "$PID_FILE"
    echo "stopped"
    return 0
  fi
  kill "$pid"
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! is_webui_pid "$pid"; then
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
    echo "WebUI running (PID $pid)"
  else
    echo "stopped"
    return 1
  fi
}

case "$ACTION" in
  start|stop|restart)
    umask 077
    if ! mkdir "${PID_FILE}.lock"; then
      echo "Cannot acquire WebUI lock at ${PID_FILE}.lock" >&2
      exit 1
    fi
    trap 'rmdir "${PID_FILE}.lock"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    ;;
esac

case "$ACTION" in
  start) start ;;
  stop) stop ;;
  restart) stop; start ;;
  status) status ;;
  *) usage; exit 2 ;;
esac
