#!/usr/bin/env bash
# Application data backup for one portfolio Compose project.
#
# Usage: infra/backup/backup.sh <compose-project> <output-dir>
#
# Produces, inside <output-dir> (which must not exist or must be empty):
#   mysql.sql.gz              logical dump (mysqldump --single-transaction --routines)
#   api_private_media.tar.gz  volume <project>_api_private_media (numeric owners)
#   api_public_media.tar.gz   volume <project>_api_public_media  (numeric owners)
#   MANIFEST.sha256           sha256 of the three artifacts above
#
# The database credentials are read by the shell INSIDE the mysql container
# from its own environment; they never reach the host command line, this
# script's output or any file. Media volumes are mounted read-only in a
# throwaway container (default image: the project's own api image, already
# local; override with PORTFOLIO_BACKUP_HELPER_IMAGE).
#
# The output directory and artifacts are owner-only (umask 077, dir 0700).
#
# Any failure exits non-zero and removes the partial output directory.
# Only projects named portfolio-v1-* are accepted unless
# PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1 is set; operations adapts paths,
# schedule, retention and offsite copy outside this repository.
set -euo pipefail
export MSYS_NO_PATHCONV=1
# Artifacts hold the admin hash, sessions, drafts and private media: owner-only
# (dir 0700, files 0600). Host-side redirects create every file, so the umask applies.
umask 077

PROJECT="${1:-}"
OUT="${2:-}"
if [ -z "$PROJECT" ] || [ -z "$OUT" ]; then
    echo "usage: backup.sh <compose-project> <output-dir>" >&2
    exit 2
fi
if [ "${PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT:-}" != "1" ]; then
    case "$PROJECT" in
        portfolio-v1-?*) ;;
        *)
            echo "REFUSED: project '${PROJECT}' does not start with 'portfolio-v1-' (set PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1 to override deliberately)." >&2
            exit 2
            ;;
    esac
fi

if [ -e "$OUT" ] && { [ ! -d "$OUT" ] || [ -n "$(ls -A "$OUT")" ]; }; then
    echo "REFUSED: output '${OUT}' exists and is not an empty directory." >&2
    exit 2
fi

container() { # service [-a]
    docker ps ${2:-} -q \
        --filter "label=com.docker.compose.project=${PROJECT}" \
        --filter "label=com.docker.compose.service=$1" | head -n1
}
MYSQL_ID="$(container mysql)"
API_ID="$(container api -a)"
if [ -z "$MYSQL_ID" ] || [ -z "$API_ID" ]; then
    echo "REFUSED: project '${PROJECT}' needs a running mysql container and an api container." >&2
    exit 2
fi
IMG="${PORTFOLIO_BACKUP_HELPER_IMAGE:-$(docker inspect --format '{{.Config.Image}}' "$API_ID")}"
for v in api_private_media api_public_media; do
    docker volume inspect "${PROJECT}_${v}" >/dev/null 2>&1 || {
        echo "FAILED: volume ${PROJECT}_${v} not found." >&2
        exit 1
    }
done

# Remove only what this script created: the directory itself when it made it,
# otherwise just the artifacts it may have written into a pre-existing empty one.
OK=0
CREATED=0
[ -d "$OUT" ] || CREATED=1
cleanup() {
    [ "$OK" = "1" ] && return 0
    if [ "$CREATED" = "1" ]; then
        rm -rf "$OUT"
    else
        ( cd "$OUT" && rm -f mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz MANIFEST.sha256 )
    fi
    echo "FAILED: backup incomplete; partial artifacts removed from '${OUT}'." >&2
}
trap cleanup EXIT
mkdir -p "$OUT"
chmod 700 "$OUT"

echo "backup: dumping database of ${PROJECT}"
docker exec -i "$MYSQL_ID" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysqldump --single-transaction --routines --no-tablespaces --default-character-set=utf8mb4 -u"$MYSQL_USER" "$MYSQL_DATABASE"' \
    | gzip -c > "$OUT/mysql.sql.gz"
gzip -dc "$OUT/mysql.sql.gz" | tail -n 2 | grep -q 'Dump completed' || {
    echo "FAILED: the dump is incomplete." >&2
    exit 1
}

for v in api_private_media api_public_media; do
    echo "backup: archiving volume ${PROJECT}_${v}"
    docker run --rm --user 0 --entrypoint tar -v "${PROJECT}_${v}:/data:ro" "$IMG" \
        -C /data --numeric-owner -czf - . > "$OUT/${v}.tar.gz"
    gzip -t "$OUT/${v}.tar.gz"
done

( cd "$OUT" && sha256sum mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz > MANIFEST.sha256 )
OK=1
echo "backup: OK -> ${OUT}"
