#!/usr/bin/env bash
# Seed clearly FAKE published content into a DISPOSABLE production-runtime
# stack, through the application's own domain actions.
#
# Usage: infra/validation/seed-synthetic.sh <compose-project>
#
# Safety: only compose projects named portfolio-v1-* are accepted, and the
# script refuses to write when the database already holds ANY content (rows in
# any content table, or a non-pristine Profile/Site singleton), draft or not. Never run it against persistent data. It prints no secrets.
#
# The api container is located through its Docker Compose labels, so no
# environment file is needed and no other project can be reached.
set -euo pipefail

PROJECT="${1:-}"
case "$PROJECT" in
    portfolio-v1-?*) ;;
    *)
        echo "REFUSED: compose project '${PROJECT}' does not start with 'portfolio-v1-'; the synthetic fixture only targets disposable stacks." >&2
        exit 2
        ;;
esac

# Keep Git Bash from rewriting container paths such as /tmp/....
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RUN_DIR="/tmp/portfolio-synthetic"

# Host paths handed to docker.exe must be native on Git Bash for Windows.
hostpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf "%s" "$1"; fi; }

TMP="$(mktemp -d)"
API_ID=""
cleanup() {
    if [ -n "$API_ID" ]; then
        docker exec -u root "$API_ID" rm -rf "$RUN_DIR" >/dev/null 2>&1 || true
    fi
    rm -rf "$TMP"
}
trap cleanup EXIT

API_ID="$(docker ps -q \
    --filter "label=com.docker.compose.project=${PROJECT}" \
    --filter "label=com.docker.compose.service=api")"
if [ -z "$API_ID" ] || [ "$(printf '%s\n' "$API_ID" | wc -l)" != "1" ]; then
    API_ID=""
    echo "REFUSED: expected exactly one running api container in project '${PROJECT}'." >&2
    exit 2
fi

bash "$HERE/fixtures/make-assets.sh" "$TMP/assets" >/dev/null

docker exec -u root "$API_ID" sh -c "rm -rf $RUN_DIR && mkdir -p $RUN_DIR/assets"
docker cp "$(hostpath "$HERE/fixtures/synthetic-content.php")" "${API_ID}:${RUN_DIR}/synthetic-content.php"
docker cp "$(hostpath "$TMP/assets")/." "${API_ID}:${RUN_DIR}/assets"
docker exec -u root "$API_ID" chown -R www-data:www-data "$RUN_DIR"

# HOME must be writable for tinker (psysh writes its config there).
run_fixture() {
    docker exec -u www-data -e HOME=/tmp \
        -e SYNTHETIC_MODE="$1" -e SYNTHETIC_ASSET_DIR="$RUN_DIR/assets" "$API_ID" \
        php artisan tinker --execute="require '$RUN_DIR/synthetic-content.php';"
}

CHECK="$(run_fixture check 2>&1)" || { echo "$CHECK" >&2; echo "FAILED: could not inspect the database." >&2; exit 1; }
ROWS="$(printf '%s\n' "$CHECK" | sed -n 's/.*SYNTHETIC_EXISTING_CONTENT=\([0-9]*\).*/\1/p' | tail -n1)"
if [ -z "$ROWS" ]; then
    echo "$CHECK" >&2
    echo "FAILED: could not determine whether the database is empty." >&2
    exit 1
fi
if [ "$ROWS" != "0" ]; then
    DETAIL="$(printf '%s\n' "$CHECK" | sed -n 's/.*SYNTHETIC_EXISTING_CONTENT=[0-9]* //p' | tail -n1)"
    echo "REFUSED: project '${PROJECT}' already holds content (${DETAIL}); the synthetic fixture only runs on a freshly migrated, empty disposable database." >&2
    exit 3
fi

OUT="$(run_fixture seed 2>&1)" || { echo "$OUT" >&2; echo "FAILED: the synthetic fixture did not complete." >&2; exit 1; }
COUNTS="$(printf '%s\n' "$OUT" | sed -n 's/.*SYNTHETIC_COUNTS=\(.*\)$/\1/p' | tail -n1)"
if [ -z "$COUNTS" ]; then
    echo "$OUT" >&2
    echo "FAILED: the fixture printed no counts." >&2
    exit 1
fi
printf '%s\n' "$COUNTS"
