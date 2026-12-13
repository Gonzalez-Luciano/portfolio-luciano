#!/usr/bin/env bash
# Disposable end-to-end proof of infra/backup/backup.sh and restore.sh.
#
# Usage: bash infra/validation/backup-restore-test.sh
#
# Creates and destroys ONLY the compose projects portfolio-v1-bkp-a and
# portfolio-v1-bkp-b, on loopback port 28000 (override: BKP_TEST_PORT; image tags: GATEWAY_IMAGE/WEB_IMAGE/API_IMAGE; never the production port),
# one at a time. All secrets are random, live in a temporary env file outside
# the repository and are deleted on exit. Prints a PASS/FAIL summary and exits
# non-zero on any failure. It never contacts production.
set -uo pipefail
export MSYS_NO_PATHCONV=1

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
A="portfolio-v1-bkp-a"
B="portfolio-v1-bkp-b"
PORT="${BKP_TEST_PORT:-28000}"
BASE="http://127.0.0.1:${PORT}"

hostpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }

WORK="$(mktemp -d)" || { echo "FAILED: cannot create a temporary directory." >&2; exit 1; }
ENV_FILE="$WORK/disposable.env"
LOG="$WORK/compose.log"
BK="$WORK/backup"
PASS=0
FAIL=0
RESULTS=()

umask 077
{
    echo "GATEWAY_HOST=127.0.0.1"
    echo "GATEWAY_PORT=${PORT}"
    echo "APP_URL=${BASE}"
    echo "APP_KEY=base64:$(openssl rand -base64 32)"
    echo "SESSION_SECURE_COOKIE=false"
    echo "MYSQL_DATABASE=portfolio"
    echo "MYSQL_USER=portfolio"
    echo "MYSQL_PASSWORD=$(openssl rand -hex 16)"
    echo "MYSQL_ROOT_PASSWORD=$(openssl rand -hex 16)"
    # Optional: test specific image tags instead of the *:local ones.
    [ -n "${GATEWAY_IMAGE:-}" ] && echo "GATEWAY_IMAGE=${GATEWAY_IMAGE}"
    [ -n "${WEB_IMAGE:-}" ] && echo "WEB_IMAGE=${WEB_IMAGE}"
    [ -n "${API_IMAGE:-}" ] && echo "API_IMAGE=${API_IMAGE}"
} > "$ENV_FILE"

dc() {
    local p="$1"; shift
    docker compose -p "$p" --project-directory "$(hostpath "$ROOT")" \
        --env-file "$(hostpath "$ENV_FILE")" -f "$(hostpath "$ROOT/compose.production.yaml")" "$@"
}

teardown() {
    local p
    for p in "$A" "$B"; do
        dc "$p" down -v --remove-orphans >>"$LOG" 2>&1 || true
    done
}
cleanup() {
    teardown
    rm -rf "$WORK"
}
trap cleanup EXIT

record() { # name status [detail]
    if [ "$2" = PASS ]; then PASS=$((PASS + 1)); else FAIL=$((FAIL + 1)); fi
    RESULTS+=("$2  $1${3:+  ($3)}")
    printf '%s  %s%s\n' "$2" "$1" "${3:+  ($3)}"
}
check() { # name command...
    local name="$1"; shift
    if "$@" >/dev/null 2>&1; then record "$name" PASS; else record "$name" FAIL; fi
}
finish() {
    echo
    echo "=== SUMMARY ==="
    printf '%s\n' "${RESULTS[@]}"
    echo "PASS=${PASS} FAIL=${FAIL} duration=${SECONDS}s"
    if [ "$FAIL" -eq 0 ]; then echo "RESULT: PASS"; exit 0; fi
    echo "RESULT: FAIL"
    exit 1
}
die() { record "$1" FAIL "${2:-}"; [ -s "$LOG" ] && tail -n 15 "$LOG" >&2; finish; }
stage() { echo; echo "--- $1 (t=${SECONDS}s)"; }

cid() { docker ps -q --filter "label=com.docker.compose.project=$1" --filter "label=com.docker.compose.service=$2" | head -n1; }
helper_image() { docker inspect --format '{{.Config.Image}}' "$(cid "$1" api)"; }
http() { curl -s -o /dev/null -w '%{http_code} %{content_type}' "${BASE}$1"; }
up() { dc "$1" up -d --wait --wait-timeout 300 >>"$LOG" 2>&1; }

table_counts() {
    docker exec "$(cid "$1" mysql)" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD"; export MYSQL_PWD
for t in $(mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SHOW TABLES"); do
  printf "%s %s\n" "$t" "$(mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SELECT COUNT(*) FROM \`$t\`")"
done' | sort
}
table_total() { docker exec "$(cid "$1" mysql)" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD"; export MYSQL_PWD; mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SHOW TABLES"' | wc -l | tr -d ' '; }
vol_run() { # project volume shell-script
    docker run --rm --user 0 --entrypoint sh -v "$1_$2:/data:ro" "$(helper_image "$1")" -c "$3"
}
file_hashes() { vol_run "$1" "$2" 'cd /data && find . -type f -exec sha256sum {} + | sort -k2'; }
file_owners() { vol_run "$1" "$2" 'cd /data && find . -printf "%U:%G %p\n" | sort -k2'; }
file_modes() { vol_run "$1" "$2" 'cd /data && find . -printf "%m %p\n" | sort -k2'; }
api_hash() { curl -fsS "${BASE}/api/v1/es/projects" | sha256sum | cut -d' ' -f1; }

stage "A: start from empty volumes"
up "$A" || die "A starts healthy"
record "A starts healthy" PASS
docker exec -u www-data "$(cid "$A" api)" php artisan migrate --force >>"$LOG" 2>&1 || die "A migrate"
record "A migrate" PASS

stage "A: synthetic content"
SEED="$(bash "$HERE/seed-synthetic.sh" "$A" 2>&1)" || { echo "$SEED"; die "A seed synthetic content"; }
record "A seed synthetic content" PASS "$SEED"

stage "A: non-ASCII round-trip value (disposable database only)"
UTF_HEX="636166C3A920E298952020F09F9A8020C391616E64C3BA"  # utf8mb4: accents, a BMP symbol and an emoji
printf "UPDATE profiles SET short_summary_es = CONVERT(UNHEX('%s') USING utf8mb4) WHERE singleton_key = 'default';" "$UTF_HEX"     | docker exec -i "$(cid "$A" mysql)" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --default-character-set=utf8mb4 -u"$MYSQL_USER" "$MYSQL_DATABASE"'     && record "A non-ASCII summary written" PASS || die "A non-ASCII summary written"
utf_hex() { docker exec "$(cid "$1" mysql)" sh -c 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -N -B -u"$MYSQL_USER" "$MYSQL_DATABASE" -e "SELECT HEX(short_summary_es) FROM profiles WHERE singleton_key = \"default\""'; }
[ "$(utf_hex "$A")" = "$UTF_HEX" ] && record "A non-ASCII value stored as utf8mb4" PASS || die "A non-ASCII value stored as utf8mb4"

stage "A: record baseline"
BODY_A="$(curl -fsS "${BASE}/api/v1/es/projects")"
HASH_API_A="$(printf '%s' "$BODY_A" | sha256sum | cut -d' ' -f1)"
IMG_PATH="$(printf '%s' "$BODY_A" | sed 's#\\/#/#g' | grep -o '/storage/[A-Za-z0-9._/%-]*' | head -n1)"
table_counts "$A" > "$WORK/counts_a.txt"
file_hashes "$A" api_private_media > "$WORK/priv_a.txt"
file_hashes "$A" api_public_media > "$WORK/pub_a.txt"
file_owners "$A" api_private_media > "$WORK/priv_own_a.txt"
file_owners "$A" api_public_media > "$WORK/pub_own_a.txt"
echo "tables: $(wc -l < "$WORK/counts_a.txt")  rows: $(awk '{s+=$2} END {print s}' "$WORK/counts_a.txt")"
echo "private files: $(wc -l < "$WORK/priv_a.txt")  public files: $(wc -l < "$WORK/pub_a.txt")  image path: ${IMG_PATH:-none}"
[ -n "$IMG_PATH" ] || die "A exposes a /storage image URL in the projects API"
[ "$(wc -l < "$WORK/priv_a.txt")" -gt 0 ] && [ "$(wc -l < "$WORK/pub_a.txt")" -gt 0 ] || die "A has media in both volumes"
record "A baseline recorded" PASS "api=${HASH_API_A:0:12}"

stage "A: backup"
T0=$SECONDS
# Run under a permissive caller umask: the script itself must make the artifacts private.
( umask 022; bash "$ROOT/infra/backup/backup.sh" "$A" "$BK" ) || die "backup.sh succeeds"
record "backup.sh succeeds" PASS "$((SECONDS - T0))s"
ls -l "$BK"
check "backup produces the four artifacts" bash -c "cd '$BK' && ls mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz MANIFEST.sha256"
# Artifact permissions. Docker Desktop bind mounts and NTFS (Git Bash) do not
# honour POSIX modes, so first probe whether this filesystem does. If it does,
# assert the real modes; if not, assert the umask guard statically (it must come
# before the first mkdir/write in backup.sh) and say so.
# Probe: the filesystem honours the umask only if a permissive umask yields 0644
# and a strict one 0600 (NTFS/Git Bash derives modes from inherited ACLs instead).
PROBE="$WORK/modeprobe"; mkdir "$PROBE"
( umask 022; : > "$PROBE/loose" ); ( umask 077; : > "$PROBE/strict" )
if [ "$(stat -c %a "$PROBE/loose" 2>/dev/null)" = "644" ] && [ "$(stat -c %a "$PROBE/strict" 2>/dev/null)" = "600" ]; then
    echo "info: filesystem honours modes; asserting real modes"
    [ "$(stat -c %a "$BK")" = "700" ] && record "backup out-dir is 0700" PASS || record "backup out-dir is 0700" FAIL "$(stat -c %a "$BK")"
    BADART="$(cd "$BK" && for f in mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz MANIFEST.sha256; do [ "$(stat -c %a "$f")" = "600" ] || echo "$f"; done)"
    [ -z "$BADART" ] && record "backup artifacts are 0600" PASS || record "backup artifacts are 0600" FAIL "$BADART"
else
    echo "info: filesystem ignores modes (NTFS/Git Bash); asserting the umask guard statically"
    UL="$(grep -n '^umask 077' "$ROOT/infra/backup/backup.sh" | head -n1 | cut -d: -f1)"
    FW="$(grep -n 'mkdir -p "\$OUT"' "$ROOT/infra/backup/backup.sh" | head -n1 | cut -d: -f1)"
    [ -n "$UL" ] && [ -n "$FW" ] && [ "$UL" -lt "$FW" ] && record "backup.sh sets umask 077 before creating anything (static; modes not honoured here)" PASS || record "backup.sh sets umask 077 before creating anything (static; modes not honoured here)" FAIL
fi
check "backup refuses a non-empty output directory" bash -c "! bash '$ROOT/infra/backup/backup.sh' '$A' '$BK'"
check "backup refuses a project outside portfolio-v1-*" bash -c "! bash '$ROOT/infra/backup/backup.sh' portfolio-other '$WORK/never'"
[ ! -e "$WORK/never" ] || record "refused backup left nothing behind" FAIL

mkdir "$WORK/preexisting-empty"
PORTFOLIO_BACKUP_HELPER_IMAGE="portfolio-missing.invalid/x:none" bash "$ROOT/infra/backup/backup.sh" "$A" "$WORK/preexisting-empty" >/dev/null 2>&1 && RC=0 || RC=$?
[ "$RC" -ne 0 ] && record "failing backup exits non-zero" PASS "exit $RC" || record "failing backup exits non-zero" FAIL
[ -d "$WORK/preexisting-empty" ] && [ -z "$(ls -A "$WORK/preexisting-empty")" ] && record "pre-existing empty out-dir survives a failed backup, emptied" PASS || record "pre-existing empty out-dir survives a failed backup, emptied" FAIL
PORTFOLIO_BACKUP_HELPER_IMAGE="portfolio-missing.invalid/x:none" bash "$ROOT/infra/backup/backup.sh" "$A" "$WORK/created-by-script" >/dev/null 2>&1 && RC=0 || RC=$?
[ "$RC" -ne 0 ] && [ ! -e "$WORK/created-by-script" ] && record "script-created out-dir is removed after a failed backup" PASS || record "script-created out-dir is removed after a failed backup" FAIL

stage "A: destroy (down -v)"
dc "$A" down -v --remove-orphans >>"$LOG" 2>&1 || die "A down -v"
record "A destroyed with volumes" PASS

stage "B: start from EMPTY volumes (no migrate)"
up "$B" || die "B starts healthy"
record "B starts healthy" PASS
[ "$(table_total "$B")" = "0" ] && record "B database starts empty" PASS || die "B database starts empty"

stage "B: negative tests before any restore"
cp -r "$BK" "$WORK/tampered"
printf '\377' | dd of="$WORK/tampered/api_private_media.tar.gz" bs=1 seek=40 conv=notrunc 2>/dev/null
OUT="$(bash "$ROOT/infra/backup/restore.sh" "$B" "$WORK/tampered" 2>&1)"; RC=$?
echo "$OUT" | tail -n 3
[ "$RC" -ne 0 ] && echo "$OUT" | grep -q 'verification failed' && record "tampered artifact aborts restore" PASS "exit $RC" || record "tampered artifact aborts restore" FAIL "exit $RC"
[ "$(table_total "$B")" = "0" ] && record "tampered restore changed nothing in the database" PASS || record "tampered restore changed nothing in the database" FAIL
[ -z "$(vol_run "$B" api_private_media 'find /data -mindepth 1 ! -path /data/.gitignore | head -n1')" ] && record "tampered restore changed nothing in the media volume" PASS || record "tampered restore changed nothing in the media volume" FAIL
OUT="$(bash "$ROOT/infra/backup/restore.sh" portfolio-other "$BK" 2>&1)"; RC=$?
[ "$RC" -ne 0 ] && echo "$OUT" | grep -q 'portfolio-v1-' && record "restore refuses a project outside portfolio-v1-*" PASS "exit $RC" || record "restore refuses a project outside portfolio-v1-*" FAIL "exit $RC"

mroot() { docker exec "$(cid "$B" mysql)" sh -c "MYSQL_PWD=\"\$MYSQL_ROOT_PASSWORD\" exec mysql -uroot -e \"ALTER USER \\\"\$MYSQL_USER\\\"@\\\"%\\\" ACCOUNT $1\""; }
mroot LOCK >/dev/null 2>&1 || record "locked the app database user" FAIL
OUT="$(bash "$ROOT/infra/backup/restore.sh" "$B" "$BK" 2>&1)"; RC=$?
echo "$OUT" | tail -n 3
mroot UNLOCK >/dev/null 2>&1 || record "unlocked the app database user" FAIL
if [ "$RC" -ne 0 ] && ! echo "$OUT" | grep -q 'restore: importing'; then record "emptiness probe failure aborts restore (fail closed)" PASS "exit $RC"; else record "emptiness probe failure aborts restore (fail closed)" FAIL "exit $RC"; fi
[ "$(table_total "$B")" = "0" ] && record "probe-failure restore changed nothing" PASS || record "probe-failure restore changed nothing" FAIL

stage "B: restore (full)"
T0=$SECONDS
bash "$ROOT/infra/backup/restore.sh" "$B" "$BK" || die "restore.sh succeeds"
record "restore.sh succeeds" PASS "$((SECONDS - T0))s"
OUT="$(bash "$ROOT/infra/backup/restore.sh" "$B" "$BK" 2>&1)"; RC=$?
echo "$OUT" | tail -n 3
[ "$RC" -ne 0 ] && echo "$OUT" | grep -qi 'force' && record "restore refuses a non-empty target without --force" PASS "exit $RC" || record "restore refuses a non-empty target without --force" FAIL "exit $RC"

stage "B: verify (before restarting api, so restore alone enforces ownership)"
table_counts "$B" > "$WORK/counts_b.txt"
file_hashes "$B" api_private_media > "$WORK/priv_b.txt"
file_hashes "$B" api_public_media > "$WORK/pub_b.txt"
file_owners "$B" api_private_media > "$WORK/priv_own_b.txt"
file_owners "$B" api_public_media > "$WORK/pub_own_b.txt"
check "row counts equal for every table" diff "$WORK/counts_a.txt" "$WORK/counts_b.txt"
check "private media sha256 equal" diff "$WORK/priv_a.txt" "$WORK/priv_b.txt"
check "public media sha256 equal" diff "$WORK/pub_a.txt" "$WORK/pub_b.txt"
check "private media owner:group equal to source" diff "$WORK/priv_own_a.txt" "$WORK/priv_own_b.txt"
check "public media owner:group equal to source" diff "$WORK/pub_own_a.txt" "$WORK/pub_own_b.txt"
check "every restored path is owned by uid 33 (www-data)" bash -c "! cat '$WORK/priv_own_b.txt' '$WORK/pub_own_b.txt' | grep -v '^33:33 '"
BADMODE="$( { file_modes "$B" api_private_media; file_modes "$B" api_public_media; } | awk '{m=sprintf("%03d",$1); u=substr(m,length(m)-2,1); g=substr(m,length(m)-1,1); if (u<6 || g<6) print}' | wc -l | tr -d ' ')"
[ "$BADMODE" = "0" ] && record "modes grant user+group rw (ug+rwX scheme)" PASS || record "modes grant user+group rw (ug+rwX scheme)" FAIL "$BADMODE paths"

stage "B: restart api and verify over HTTP"
dc "$B" restart api >>"$LOG" 2>&1 && up "$B" || die "B api restarts healthy"
record "B api restarts healthy" PASS
[ "$(utf_hex "$B")" = "$UTF_HEX" ] && record "non-ASCII (utf8mb4) value round-trips" PASS || record "non-ASCII (utf8mb4) value round-trips" FAIL
check "api health /up OK" curl -fsS "${BASE}/up"
HASH_API_B="$(api_hash)"
[ "$HASH_API_A" = "$HASH_API_B" ] && record "projects API body hash equal" PASS "${HASH_API_B:0:12}" || record "projects API body hash equal" FAIL
R="$(http "$IMG_PATH")"; case "$R" in "200 image/"*) record "project image served" PASS "$R";; *) record "project image served" FAIL "$R";; esac
R="$(http /cv/luciano-gonzalez-es.pdf)"; case "$R" in "200 application/pdf"*) record "CV ES served" PASS "$R";; *) record "CV ES served" FAIL "$R";; esac
R="$(http /cv/luciano-gonzalez-en.pdf)"; case "$R" in "200 application/pdf"*) record "CV EN served" PASS "$R";; *) record "CV EN served" FAIL "$R";; esac
check "smoke-production.sh all PASS" bash "$HERE/smoke-production.sh" "$BASE"
bash "$ROOT/infra/backup/restore.sh" "$B" "$BK" --force >/dev/null 2>&1 && record "restore --force over existing data succeeds" PASS || record "restore --force over existing data succeeds" FAIL
table_counts "$B" > "$WORK/counts_b2.txt"
check "after --force the row counts still equal the source" diff "$WORK/counts_a.txt" "$WORK/counts_b2.txt"
file_hashes "$B" api_private_media > "$WORK/priv_b2.txt"
file_hashes "$B" api_public_media > "$WORK/pub_b2.txt"
check "after --force the private media hashes still equal the source" diff "$WORK/priv_a.txt" "$WORK/priv_b2.txt"
check "after --force the public media hashes still equal the source" diff "$WORK/pub_a.txt" "$WORK/pub_b2.txt"

stage "B: valid-manifest but truncated dump must abort --force BEFORE wiping"
mkdir "$WORK/badtrailer"
cp "$BK/api_private_media.tar.gz" "$BK/api_public_media.tar.gz" "$WORK/badtrailer/"
gzip -dc "$BK/mysql.sql.gz" | head -c 2000 | gzip -c > "$WORK/badtrailer/mysql.sql.gz"
( cd "$WORK/badtrailer" && sha256sum mysql.sql.gz api_private_media.tar.gz api_public_media.tar.gz > MANIFEST.sha256 )
OUT="$(bash "$ROOT/infra/backup/restore.sh" "$B" "$WORK/badtrailer" --force 2>&1)"; RC=$?
echo "$OUT" | tail -n 3
table_counts "$B" > "$WORK/counts_b4.txt"
[ "$RC" -ne 0 ] && record "truncated dump (valid manifest) aborts --force restore" PASS "exit $RC" || record "truncated dump (valid manifest) aborts --force restore" FAIL "exit $RC"
check "database untouched after the aborted --force restore" diff "$WORK/counts_a.txt" "$WORK/counts_b4.txt"
[ "$(utf_hex "$B")" = "$UTF_HEX" ] && record "non-ASCII value intact after the aborted --force restore" PASS || record "non-ASCII value intact after the aborted --force restore" FAIL

stage "SECOND CASE: public media volume left empty"
dc "$B" down -v --remove-orphans >>"$LOG" 2>&1 || die "B down -v (second case)"
up "$B" || die "B restarts empty (second case)"
bash "$ROOT/infra/backup/restore.sh" "$B" "$BK" --skip-public-media || die "restore --skip-public-media succeeds"
record "restore --skip-public-media succeeds" PASS
dc "$B" restart api >>"$LOG" 2>&1 && up "$B" || die "B api healthy without public media"
check "second case: api health /up OK" curl -fsS "${BASE}/up"
table_counts "$B" > "$WORK/counts_b3.txt"
check "second case: row counts equal" diff "$WORK/counts_a.txt" "$WORK/counts_b3.txt"
file_hashes "$B" api_private_media > "$WORK/priv_b3.txt"
check "second case: private media sha256 equal" diff "$WORK/priv_a.txt" "$WORK/priv_b3.txt"
[ -z "$(vol_run "$B" api_public_media 'find /data -mindepth 1 ! -path /data/.gitignore | head -n1')" ] && record "second case: public volume stays empty" PASS || record "second case: public volume stays empty" FAIL
R="$(http "$IMG_PATH")"
case "$R" in 404*) record "second case: /storage image is 404 until republished" PASS "$R";; *) record "second case: /storage image is 404 until republished" FAIL "$R";; esac
R="$(http /api/v1/es/projects)"
echo "info: projects API in second case -> $R; body hash equal to A: $([ "$(api_hash)" = "$HASH_API_A" ] && echo yes || echo no)"
echo "info: CV ES in second case -> $(http /cv/luciano-gonzalez-es.pdf)"
echo "info: CV EN in second case -> $(http /cv/luciano-gonzalez-en.pdf)"

stage "teardown"
teardown
check "no leftover containers of the two projects" bash -c "[ -z \"\$(docker ps -aq --filter label=com.docker.compose.project=$A --filter label=com.docker.compose.project=$B)\" ]"
check "no leftover volumes of the two projects" bash -c "[ -z \"\$(docker volume ls -q --filter name=^${A}_ --filter name=^${B}_)\" ]"
finish
