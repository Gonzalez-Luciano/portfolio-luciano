#!/usr/bin/env bash
# Runtime end-to-end tests (Playwright) against a DISPOSABLE local production
# runtime with synthetic content and a disposable administrator.
#
# Usage: bash infra/validation/e2e-runtime.sh [--keep] [playwright args...]
#
# Creates and destroys ONLY the compose project portfolio-v1-e2e, bound to
# loopback port ${E2E_PORT:-28300} (never the production port). All secrets are
# random and live in temporary files OUTSIDE the repository, deleted on exit.
# --keep leaves the stack up and prints only the URL and the path of the file
# holding the admin password (never the password). Exit code = Playwright's.
# It never contacts production.
set -uo pipefail
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
P="portfolio-v1-e2e"
PORT="${E2E_PORT:-28300}"
BASE="http://127.0.0.1:${PORT}"
ADMIN_EMAIL="admin@example.test"

case "$PORT" in 8000|28000) echo "REFUSED: port ${PORT} is reserved." >&2; exit 2 ;; esac

KEEP=0
ARGS=()
for a in "$@"; do
    if [ "$a" = "--keep" ]; then KEEP=1; else ARGS+=("$a"); fi
done

hostpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

WORK="$(mktemp -d)" || { echo "FAILED: cannot create a temporary directory." >&2; exit 1; }
ENV_FILE="$WORK/disposable.env"
PW_FILE="$WORK/admin-password"
LOG="$WORK/compose.log"

umask 077
{
    echo "GATEWAY_HOST=127.0.0.1"
    echo "GATEWAY_PORT=${PORT}"
    echo "APP_URL=${BASE}"
    echo "APP_KEY=base64:$(openssl rand -base64 32 | tr -d '\r')"
    echo "MYSQL_DATABASE=portfolio"
    echo "MYSQL_USER=portfolio"
    echo "MYSQL_PASSWORD=$(openssl rand -hex 16 | tr -d '\r')"
    echo "MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16 | tr -d '\r')"
    [ -n "${GATEWAY_IMAGE:-}" ] && echo "GATEWAY_IMAGE=${GATEWAY_IMAGE}"
    [ -n "${WEB_IMAGE:-}" ] && echo "WEB_IMAGE=${WEB_IMAGE}"
    [ -n "${API_IMAGE:-}" ] && echo "API_IMAGE=${API_IMAGE}"
} > "$ENV_FILE"
# SESSION_SECURE_COOKIE is deliberately left at the production default (true).
openssl rand -hex 12 | tr -d '\r\n' > "$PW_FILE"

dc() {
    docker compose -p "$P" --project-directory "$(hostpath "$ROOT")" \
        --env-file "$(hostpath "$ENV_FILE")" -f "$(hostpath "$ROOT/compose.production.yaml")" "$@"
}

cleanup() {
    if [ "$KEEP" = 1 ]; then
        echo
        echo "Stack kept: project ${P}"
        echo "URL: ${BASE}"
        echo "Admin: ${ADMIN_EMAIL}; password file: $(hostpath "$PW_FILE")"
        echo "Env file kept at: $(hostpath "$ENV_FILE")"
        echo "Tear down: docker compose -p ${P} --env-file <env file> -f compose.production.yaml down -v"
        return
    fi
    dc down -v --remove-orphans >>"$LOG" 2>&1 || true
    rm -rf "$WORK"
}
trap cleanup EXIT

fail() { echo "FAILED: $1" >&2; [ -s "$LOG" ] && tail -n 20 "$LOG" >&2; exit 1; }

echo "--- pre-clean (only project ${P})"
dc down -v --remove-orphans >>"$LOG" 2>&1 || true

echo "--- starting ${P} on ${BASE}"
dc up -d --build --wait --wait-timeout 600 >>"$LOG" 2>&1 || fail "the stack did not become healthy."

echo "--- migrate"
dc exec -T -u www-data api php artisan migrate --force >>"$LOG" 2>&1 || fail "migrate."

echo "--- synthetic content"
bash "$HERE/seed-synthetic.sh" "$P" || fail "synthetic content."

echo "--- disposable administrator"
# The password reaches the container through stdin (never argv or the environment), is read once by
# tinker and the file is removed immediately.
dc exec -T -u www-data api sh -c 'umask 077; cat > /tmp/e2e-admin-pw' < "$PW_FILE" || fail "admin password transfer."
dc exec -T -u www-data -e HOME=/tmp -e E2E_ADMIN_EMAIL="$ADMIN_EMAIL" api     php artisan tinker --execute='$f = "/tmp/e2e-admin-pw"; $pw = trim((string) file_get_contents($f)); unlink($f); $u = new App\Models\User; $u->name = "E2E Admin"; $u->email = getenv("E2E_ADMIN_EMAIL"); $u->password = $pw; $u->is_admin = true; $u->save(); echo "E2E_ADMIN_CREATED
";'     >"$WORK/admin.log" 2>&1 || fail "admin creation."
grep -q E2E_ADMIN_CREATED "$WORK/admin.log" || fail "admin creation did not confirm."

export E2E_BASE_URL="$BASE"
export E2E_ADMIN_EMAIL="$ADMIN_EMAIL"
export E2E_ADMIN_PASSWORD_FILE="$(hostpath "$PW_FILE")"

echo "--- playwright (runtime)"
cd "$ROOT/web" || exit 1
pnpm exec playwright test -c playwright.runtime.config.ts ${ARGS[@]+"${ARGS[@]}"}
RC=$?
echo "--- playwright exit ${RC} (t=${SECONDS}s)"
exit "$RC"
