#!/usr/bin/env bash
# Runs the REAL infra/docker/web/entrypoint.sh against environment cases and
# checks the analytics origin, the derived Content-Security-Policy and the
# content of /runtime-config.json (`{}` when analytics is off, never absent). No Docker needed: the entrypoint is executed
# with PORTFOLIO_WEB_ROOT pointing at a throwaway directory and `exec`s a probe
# that prints the environment it hands to the web server.
#
# Usage: infra/validation/test-web-entrypoint.sh
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENTRYPOINT="${ROOT}/infra/docker/web/entrypoint.sh"
PASS=0
FAIL=0
CR=$'\r'
GOOD_ID="3f2b8c1e-5a47-4d9e-9b0a-1c2d3e4f5a6b"
NIL_ID="00000000-0000-0000-0000-000000000000"

sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT

# run_case <name> <tracker-url> <website-id> <expected-origin> <expect-config yes|no>
run_case() {
    local name="$1" url="$2" id="$3" want_origin="$4" want_config="$5"
    local www="${sandbox}/www" out origin csp content config=missing ok=1
    rm -rf "$www" && mkdir -p "$www"
    out="$(env -i PATH="$PATH" PORTFOLIO_WEB_ROOT="$www" UMAMI_TRACKER_URL="$url" UMAMI_WEBSITE_ID="$id" \
        sh "$ENTRYPOINT" sh -c 'printf "%s\n%s\n" "$PORTFOLIO_CSP_ANALYTICS_ORIGIN" "$PORTFOLIO_CSP"' 2>/dev/null)"
    origin="$(printf '%s\n' "$out" | sed -n 1p)"
    csp="$(printf '%s\n' "$out" | sed -n 2p)"
    # Analytics OFF must still materialize the file as exactly `{}` (served as a
    # 200, not a 404); ON must carry the umami entry. Anything else is a failure.
    if [ -f "${www}/runtime-config.json" ]; then
        content="$(cat "${www}/runtime-config.json")"
        if [ "$content" = "{}" ]; then config=no
        elif [ "$content" = "{\"umami\":{\"trackerUrl\":\"${url}\",\"websiteId\":\"${id}\"}}" ]; then config=yes
        else config=invalid; fi
    else
        config=missing
    fi
    [ "$origin" = "$want_origin" ] || ok=0
    [ "$config" = "$want_config" ] || ok=0
    local expected_csp="default-src 'self'; script-src 'self'${want_origin:+ $want_origin}; connect-src 'self'${want_origin:+ $want_origin}; img-src 'self' data:; font-src 'self'; media-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    [ "$csp" = "$expected_csp" ] || ok=0
    if [ "$ok" = 1 ]; then
        printf 'PASS  %s\n' "$name"; PASS=$((PASS + 1))
    else
        printf 'FAIL  %s (origin=[%s] want=[%s] config=%s want=%s csp=[%s])\n' "$name" "$origin" "$want_origin" "$config" "$want_config" "$csp"
        FAIL=$((FAIL + 1))
    fi
}

run_case "origin keeps scheme, host and port" "https://analytics.lucianogonzalez.dev:8443/script.js" "$GOOD_ID" "https://analytics.lucianogonzalez.dev:8443" yes
run_case "origin without port"                "https://analytics.lucianogonzalez.dev/script.js"      "$GOOD_ID" "https://analytics.lucianogonzalez.dev" yes
run_case "origin with query string"           "https://analytics.example.org/s.js?x=1"               "$GOOD_ID" "https://analytics.example.org" yes
run_case "nothing supplied"                   ""                                                     ""         "" no
run_case "missing website id"                 "https://analytics.lucianogonzalez.dev/script.js"      ""         "" no
run_case "missing tracker url"                ""                                                     "$GOOD_ID" "" no
run_case "nil website id"                     "https://analytics.lucianogonzalez.dev/script.js"      "$NIL_ID"  "" no
run_case "non-uuid website id"                "https://analytics.lucianogonzalez.dev/script.js"      "not-a-uuid" "" no
run_case "javascript: url"                    "javascript:alert(1)"                                  "$GOOD_ID" "" no
run_case "url with credentials"               "https://user:pw@analytics.lucianogonzalez.dev/s.js"   "$GOOD_ID" "" no
run_case "CSP directive injection via host"   "https://a.example;script-src *.evil.test/s.js"        "$GOOD_ID" "" no
run_case "whitespace injection via host"      "https://a.example%20x/s.js"                           "$GOOD_ID" "" no

run_case "embedded LF after a valid first line" $'https://ok.example
; script-src * ;x' "$GOOD_ID" "" no
run_case "embedded CR (byte 0x0d)"            "https://ok.example${CR}; script-src * ;x"             "$GOOD_ID" "" no
run_case "trailing CR"                        "https://analytics.lucianogonzalez.dev/script.js${CR}" "$GOOD_ID" "" no
run_case "CR inside website id"               "https://analytics.lucianogonzalez.dev/script.js"      "${GOOD_ID}${CR}" "" no
run_case "port 0"                             "https://analytics.lucianogonzalez.dev:0/s.js"         "$GOOD_ID" "" no
run_case "trailing LF"                        $'https://analytics.lucianogonzalez.dev/script.js
' "$GOOD_ID" "" no
run_case "TAB in url"                         $'https://ok.example/s.js	' "$GOOD_ID" "" no
run_case "real space in host"                 "https://a.example x/s.js"                             "$GOOD_ID" "" no
run_case "LF inside website id"               "https://analytics.lucianogonzalez.dev/script.js"      $'3f2b8c1e-5a47-4d9e-9b0a-1c2d3e4f5a6b
x' "" no
run_case "trailing LF in website id"          "https://analytics.lucianogonzalez.dev/script.js"      $'3f2b8c1e-5a47-4d9e-9b0a-1c2d3e4f5a6b
' "" no
run_case "uppercase scheme (fails closed)"    "HTTPS://analytics.lucianogonzalez.dev/script.js"      "$GOOD_ID" "" no
run_case "IPv6 bracket host"                  "https://[::1]:8443/script.js"                         "$GOOD_ID" "" no
run_case "port above 65535"                   "https://analytics.lucianogonzalez.dev:99999/s.js"     "$GOOD_ID" "" no
run_case "url longer than 2048 chars"         "https://analytics.lucianogonzalez.dev/$(printf 'a%.0s' $(seq 2100))" "$GOOD_ID" "" no
run_case "port 65535 accepted"                "https://analytics.lucianogonzalez.dev:65535/s.js"     "$GOOD_ID" "https://analytics.lucianogonzalez.dev:65535" yes

# Valid configurations must log only the "analytics ENABLED" line on stderr
# (no shell arithmetic/test noise such as "integer expression expected").
quiet_case() {
    local name="$1" url="$2" err
    err="$(env -i PATH="$PATH" PORTFOLIO_WEB_ROOT="${sandbox}/www" UMAMI_TRACKER_URL="$url" UMAMI_WEBSITE_ID="$GOOD_ID"         sh "$ENTRYPOINT" true 2>&1 >/dev/null)"
    if [ "$err" = "portfolio-web: analytics ENABLED" ]; then
        printf 'PASS  %s
' "$name"; PASS=$((PASS + 1))
    else
        printf 'FAIL  %s (stderr=[%s])
' "$name" "$err"; FAIL=$((FAIL + 1))
    fi
}
mkdir -p "${sandbox}/www"
quiet_case "stderr clean for portless url" "https://analytics.lucianogonzalez.dev/script.js"
quiet_case "stderr clean for ported url"   "https://analytics.lucianogonzalez.dev:8443/script.js"
# Prove the CR fixture really is byte 0x0d rather than empty or a duplicate of LF.
if [ "$(printf '%s' "$CR" | od -An -tx1 | tr -d ' ')" = "0d" ]; then
    printf 'PASS  CR fixture is byte 0x0d
'; PASS=$((PASS + 1))
else
    printf 'FAIL  CR fixture is not byte 0x0d
'; FAIL=$((FAIL + 1))
fi

echo
echo "passed: ${PASS}  failed: ${FAIL}"
[ "$FAIL" -eq 0 ]
