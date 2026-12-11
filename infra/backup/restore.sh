#!/usr/bin/env bash
# Restore of a backup produced by infra/backup/backup.sh.
#
# Usage: infra/backup/restore.sh <compose-project> <input-dir> [--force] [--skip-public-media]
#
# Order of operations:
#   1. verify MANIFEST.sha256 (and archive integrity); any mismatch aborts
#      BEFORE anything is touched;
#   2. refuse if the project's database has tables with rows, or either media
#      volume holds anything besides the image's stock .gitignore, unless
#      --force (which wipes the target first so the result matches the backup);
#   3. import the dump into the project's mysql;
#   4. extract the media archives into their volumes (numeric owners);
#   5. enforce www-data (uid/gid 33) and `chmod -R ug+rwX`, the same scheme
#      infra/docker/api/production-entrypoint.sh applies on every api start to
#      storage/app/private and storage/app/public.
#
# --skip-public-media restores the database and the private media only and
# leaves the public volume untouched. The application does not regenerate
# public copies on its own, so published assets answer 404 under /storage/
# until their record is republished (docs/DEPLOYMENT.md).
#
# Stop the api (writes) before restoring on a live system; the script warns if
# it is running but never stops anything. Credentials stay inside the mysql
# container and are never printed. Only portfolio-v1-* projects are accepted
# unless PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1 is set.
set -euo pipefail
export MSYS_NO_PATHCONV=1

PROJECT="${1:-}"
IN="${2:-}"
FORCE=0
SKIP_PUBLIC=0
if [ -z "$PROJECT" ] || [ -z "$IN" ]; then
    echo "usage: restore.sh <compose-project> <input-dir> [--force] [--skip-public-media]" >&2
    exit 2
fi
shift 2
for arg in "$@"; do
    case "$arg" in
        --force) FORCE=1 ;;
        --skip-public-media) SKIP_PUBLIC=1 ;;
        *) echo "unknown option: $arg" >&2; exit 2 ;;
    esac
done
if [ "${PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT:-}" != "1" ]; then
    case "$PROJECT" in
        portfolio-v1-?*) ;;
        *)
            echo "REFUSED: project '${PROJECT}' does not start with 'portfolio-v1-' (set PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1 to override deliberately)." >&2
            exit 2
            ;;
    esac
fi

# 1. Verify before touching anything.
[ -d "$IN" ] || { echo "REFUSED: '${IN}' is not a directory." >&2; exit 2; }
for f in mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz MANIFEST.sha256; do
    [ -f "$IN/$f" ] || { echo "REFUSED: ${f} missing from '${IN}'." >&2; exit 2; }
done
for f in mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz; do
    grep -Eq "[ *]${f}\$" "$IN/MANIFEST.sha256" || { echo "REFUSED: MANIFEST does not list ${f}." >&2; exit 2; }
done
( cd "$IN" && sha256sum -c --strict MANIFEST.sha256 >/dev/null 2>&1 ) || {
    echo "REFUSED: MANIFEST verification failed (an artifact is missing, altered or corrupt); nothing was changed." >&2
    exit 2
}
gzip -t "$IN/mysql.sql.gz" "$IN/api_private_media.tar.gz" "$IN/api_public_media.tar.gz" || {
    echo "REFUSED: an archive is not valid gzip; nothing was changed." >&2
    exit 2
}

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
if [ -n "$(container api)" ]; then
    echo "WARNING: the api container is running; stop it before restoring on a live system so no writes race the restore." >&2
fi
IMG="${PORTFOLIO_BACKUP_HELPER_IMAGE:-$(docker inspect --format '{{.Config.Image}}' "$API_ID")}"
for v in api_private_media api_public_media; do
    docker volume inspect "${PROJECT}_${v}" >/dev/null 2>&1 || { echo "FAILED: volume ${PROJECT}_${v} not found." >&2; exit 1; }
done

mysql_sh() { docker exec -i "$MYSQL_ID" sh -c "$1"; }
VOL_NONEMPTY='find /data -mindepth 1 ! -path /data/.gitignore | head -n1'
vol_nonempty() { docker run --rm --user 0 --entrypoint sh -v "${PROJECT}_$1:/data:ro" "$IMG" -c "$VOL_NONEMPTY"; }

# 2. Refuse non-empty targets unless forced. Every probe fails closed: a probe
# that errors (locked account, stopped server, missing volume) aborts the
# restore instead of being read as "empty".
probe_abort() { echo "REFUSED: could not determine whether the target is empty (${1} probe failed); nothing was changed." >&2; exit 4; }
DB_STATE="$(mysql_sh 'MYSQL_PWD="$MYSQL_PASSWORD"; export MYSQL_PWD
tables=0; filled=0
list=$(mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SHOW TABLES") || exit 1
for t in $list; do
  tables=$((tables+1))
  r=$(mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SELECT EXISTS(SELECT 1 FROM \`$t\`)") || exit 1
  [ "$r" = 1 ] && filled=$((filled+1))
done
echo "$tables $filled"')" || probe_abort database
case "$DB_STATE" in
    [0-9]*" "[0-9]*) ;;
    *) probe_abort database ;;
esac
FILLED="${DB_STATE##* }"
PRIV_STATE="$(vol_nonempty api_private_media)" || probe_abort "private media volume"
PUB_STATE=""
[ "$SKIP_PUBLIC" = "1" ] || PUB_STATE="$(vol_nonempty api_public_media)" || probe_abort "public media volume"
if [ "$FORCE" != "1" ] && { [ "$FILLED" != "0" ] || [ -n "$PRIV_STATE" ] || [ -n "$PUB_STATE" ]; }; then
    echo "REFUSED: the target already holds data (tables with rows: ${FILLED}; private media: $([ -n "$PRIV_STATE" ] && echo non-empty || echo empty); public media: $([ -n "$PUB_STATE" ] && echo non-empty || echo empty)). Re-run with --force to overwrite it." >&2
    exit 3
fi

# 3. Database. The dump is proven complete BEFORE anything is wiped; the
# unavoidable remaining window is an import that fails after the wipe.
gzip -dc "$IN/mysql.sql.gz" | tail -n 2 | grep -q 'Dump completed' || {
    echo "REFUSED: the dump lacks the mysqldump completion trailer (truncated or not a complete dump); nothing was changed." >&2
    exit 2
}
if [ "$FORCE" = "1" ]; then
    echo "restore: --force, dropping existing tables of ${PROJECT}"
    mysql_sh 'MYSQL_PWD="$MYSQL_PASSWORD"; export MYSQL_PWD
list=$(mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SHOW TABLES") || exit 1
sql="SET FOREIGN_KEY_CHECKS=0;"
for t in $list; do sql="$sql DROP TABLE \`$t\`;"; done
mysql -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "$sql"' || {
        echo "FAILED: dropping the existing tables failed; the target database may be partially wiped. Re-run restore with a valid dump and --force." >&2
        exit 5
    }
fi
echo "restore: importing database"
gzip -dc "$IN/mysql.sql.gz" | mysql_sh 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u"$MYSQL_USER" "$MYSQL_DATABASE"' || {
    echo "FAILED: the database import failed; the target database is empty or partial and the media was NOT restored. Re-run restore with a valid dump and --force." >&2
    exit 5
}

# 4 + 5. Media, then ownership and modes.
restore_volume() {
    echo "restore: extracting ${1}"
    docker run --rm -i --user 0 --entrypoint sh -v "${PROJECT}_$1:/data" "$IMG" -c \
        'find /data -mindepth 1 -delete && tar -xzf - -C /data --numeric-owner -p && chown -R 33:33 /data && chmod -R ug+rwX /data' \
        < "$IN/$1.tar.gz"
}
restore_volume api_private_media
if [ "$SKIP_PUBLIC" = "1" ]; then
    echo "restore: --skip-public-media, public volume left untouched (assets answer 404 under /storage/ until republished)"
else
    restore_volume api_public_media
fi
echo "restore: OK (restart the api and run infra/validation/smoke-production.sh next)"
