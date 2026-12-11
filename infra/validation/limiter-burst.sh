#!/usr/bin/env bash
# Concurrency regression for the public API rate limiter on a DISPOSABLE
# production-runtime stack.
#
# Usage: infra/validation/limiter-burst.sh <compose-project> [rounds] [parallel]
#
# Use it ONLY on a stack you created for this run (for example one started by
# infra/validation/e2e-runtime.sh --keep or by hand with its own project name).
# Never point it at a stack someone else is using: it rewrites expirations in
# that stack's cache table.
#
# Each round is one returning visitor: the cache rows (including the per-IP
# limiter counters) are aged past their expiry, as if the visitor came back
# after more than a minute, then
# <parallel> public /api/v1 calls are fired at once from one client IP. That is
# the exact path that, on the plain database cache store, deadlocked in InnoDB
# (`insert ignore into cache`, 1213) and answered HTTP 500. Every response must
# be 2xx; any other status fails the run. Defaults: 20 rounds x 12 parallel.
#
# Safety: only compose projects named portfolio-v1-* are accepted and the
# gateway must not be on port 8000. The script sets `expiration = 0` on every
# row of the `cache` table whose key does not contain `public-content`: the
# limiter counters, but also any other cached key such as the admin login
# throttle. Public content entries and the `cache_locks` table are untouched.
# It prints no secret and never contacts production.
set -uo pipefail
export MSYS_NO_PATHCONV=1

PROJECT="${1:-}"
ROUNDS="${2:-20}"
PARALLEL="${3:-12}"
case "$PROJECT" in
    portfolio-v1-?*) ;;
    *) echo "REFUSED: compose project '${PROJECT}' does not start with 'portfolio-v1-'." >&2; exit 2 ;;
esac

container() {
    docker ps -q --filter "label=com.docker.compose.project=${PROJECT}" --filter "label=com.docker.compose.service=$1"
}
MYSQL_ID="$(container mysql)"
GATEWAY_ID="$(container gateway)"
if [ -z "$MYSQL_ID" ] || [ -z "$GATEWAY_ID" ]; then
    echo "REFUSED: project '${PROJECT}' has no running mysql and gateway containers." >&2
    exit 2
fi
HOSTPORT="$(docker port "$GATEWAY_ID" 80/tcp | head -n 1)"
case "$HOSTPORT" in *:8000|"") echo "REFUSED: gateway binding '${HOSTPORT}' is not a disposable port." >&2; exit 2 ;; esac
BASE="http://${HOSTPORT}"

# The root password stays inside the container's environment.
age_limiter_rows() {
    docker exec "$MYSQL_ID" sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" "$MYSQL_DATABASE" -e "update cache set expiration = 0 where \`key\` not like \"%public-content%\"" 2>/dev/null'
}

RESOURCES=(profile site experiences work-cases projects technologies)
URLS=()
OUTS=()
for i in $(seq 1 "$PARALLEL"); do
    URLS+=("${BASE}/api/v1/es/${RESOURCES[$(( i % ${#RESOURCES[@]} ))]}")
    OUTS+=(-o /dev/null)
done

echo "Limiter burst on ${BASE}: ${ROUNDS} rounds x ${PARALLEL} parallel calls from one IP"
TOTAL=0
BAD=0
for round in $(seq 1 "$ROUNDS"); do
    age_limiter_rows || { echo "FAILED: could not age the limiter rows." >&2; exit 1; }
    CODES="$(curl -s -Z --parallel-immediate --parallel-max "$PARALLEL" \
        -H 'X-Forwarded-For: 203.0.113.77' "${OUTS[@]}" -w '%{http_code}\n' "${URLS[@]}" | tr -d '\r')"
    for code in $CODES; do
        TOTAL=$((TOTAL + 1))
        case "$code" in
            2??) ;;
            *) BAD=$((BAD + 1)); echo "round ${round}: HTTP ${code}" ;;
        esac
    done
done

echo "requests: ${TOTAL}  non-2xx: ${BAD}"
[ "$TOTAL" -eq $((ROUNDS * PARALLEL)) ] && [ "$BAD" -eq 0 ]
