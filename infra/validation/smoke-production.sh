#!/usr/bin/env bash
# Functional smoke check for the portfolio production runtime.
#
# Verifies the HTTP contract the portfolio gateway is expected to serve. It is
# read-only: it never writes content, never mutates the database and never
# needs a credential.
#
# Usage:
#   infra/validation/smoke-production.sh [base-url]
#
# Default base URL is http://127.0.0.1:8000, the loopback entrypoint declared
# in compose.production.yaml. Operations runs the same script against the
# deployed origin after a deployment.
set -uo pipefail

BASE="${1:-http://127.0.0.1:8000}"
PASS=0
FAIL=0

red() { printf '\033[31m%s\033[0m\n' "$1"; }
green() { printf '\033[32m%s\033[0m\n' "$1"; }

# status <name> <path> <expected-code> [curl-args...]
status() {
    local name="$1" path="$2" expected="$3"
    shift 3
    local actual
    actual="$(curl -s -o /dev/null -w '%{http_code}' "$@" "${BASE}${path}")"
    if [ "$actual" = "$expected" ]; then
        green "PASS  ${name} (${path} -> ${actual})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} -> ${actual}, expected ${expected})"
        FAIL=$((FAIL + 1))
    fi
}

# status_any <name> <path> <acceptable-codes...>
# For endpoints whose code legitimately depends on whether content has been
# published yet.
status_any() {
    local name="$1" path="$2"
    shift 2
    local actual code
    actual="$(curl -s -o /dev/null -w '%{http_code}' "${BASE}${path}")"
    for code in "$@"; do
        if [ "$actual" = "$code" ]; then
            green "PASS  ${name} (${path} -> ${actual})"
            PASS=$((PASS + 1))
            return
        fi
    done
    red "FAIL  ${name} (${path} -> ${actual}, expected one of: $*)"
    FAIL=$((FAIL + 1))
}

# Substring matching is done with bash pattern matching rather than a pipe into
# `grep -q`: grep exits on its first match, which closes the pipe and makes the
# writing side die of SIGPIPE before the shell reads the exit status.
contains() { [[ "$1" == *"$2"* ]]; }

# body <name> <path> <expected-substring> [curl-args...]
body() {
    local name="$1" path="$2" needle="$3"
    shift 3
    local response
    response="$(curl -s "$@" "${BASE}${path}")"
    if contains "$response" "$needle"; then
        green "PASS  ${name}"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} does not contain: ${needle})"
        FAIL=$((FAIL + 1))
    fi
}

# header <name> <path> <expected-header-substring>
header() {
    local name="$1" path="$2" needle="$3"
    local headers
    headers="$(curl -s -D - -o /dev/null "${BASE}${path}" | tr -d '\r')"
    if contains "${headers,,}" "${needle,,}"; then
        green "PASS  ${name}"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} is missing header: ${needle})"
        FAIL=$((FAIL + 1))
    fi
}

# Response headers are fetched once per path: the gateway sends them on every
# response, and re-fetching per assertion would trip the API rate limiter.
declare -A HEADER_CACHE=()
response_headers() {
    local path="$1"
    if [ -z "${HEADER_CACHE[$path]+set}" ]; then
        HEADER_CACHE[$path]="$(curl -s -D - -o /dev/null "${BASE}${path}" | tr -d '\r')"
    fi
    printf '%s\n' "${HEADER_CACHE[$path]}"
}

# header_equals <name> <path> <header> <value>
# The header must appear exactly once with exactly this value (any status).
header_equals() {
    local name="$1" path="$2" hname="$3" value="$4"
    local matches count
    matches="$(response_headers "$path" | awk -v h="${hname,,}:" 'index(tolower($0), h)==1 {sub(/^[^:]*:[ \t]*/, ""); print}')"
    count=0
    [ -n "$matches" ] && count="$(printf '%s\n' "$matches" | wc -l)"
    if [ "$count" = "1" ] && [ "$matches" = "$value" ]; then
        green "PASS  ${name} (${path} ${hname})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} ${hname}: got ${count} value(s) [${matches//$'\n'/ | }], expected exactly one: ${value})"
        FAIL=$((FAIL + 1))
    fi
}

# header_not_value <name> <path> <header> <value>
# The header must not carry exactly this value (it may be absent or different).
header_not_value() {
    local name="$1" path="$2" hname="$3" value="$4"
    local matches
    matches="$(response_headers "$path" | awk -v h="${hname,,}:" 'index(tolower($0), h)==1 {sub(/^[^:]*:[ 	]*/, ""); print}')"
    if [ "$matches" != "$value" ]; then
        green "PASS  ${name} (${path} ${hname})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} ${hname} unexpectedly equals: ${value})"
        FAIL=$((FAIL + 1))
    fi
}

# header_matches <name> <path> <header> <extended-regex>
# The header must appear exactly once and match (case-sensitive) the regex.
header_matches() {
    local name="$1" path="$2" hname="$3" regex="$4"
    local matches count
    matches="$(response_headers "$path" | awk -v h="${hname,,}:" 'index(tolower($0), h)==1 {sub(/^[^:]*:[ 	]*/, ""); print}')"
    count=0
    [ -n "$matches" ] && count="$(printf '%s
' "$matches" | wc -l)"
    if [ "$count" = "1" ] && printf '%s' "$matches" | grep -Eq "$regex"; then
        green "PASS  ${name} (${path} ${hname})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} ${hname}: got ${count} value(s) [${matches//$'
'/ | }], expected one matching: ${regex})"
        FAIL=$((FAIL + 1))
    fi
}

# header_lacks <name> <path> <header> <regex>
# The header's value(s) must not match the regex.
header_lacks() {
    local name="$1" path="$2" hname="$3" regex="$4"
    local matches
    matches="$(response_headers "$path" | awk -v h="${hname,,}:" 'index(tolower($0), h)==1 {sub(/^[^:]*:[ 	]*/, ""); print}')"
    if ! printf '%s' "$matches" | grep -Eq "$regex"; then
        green "PASS  ${name} (${path} ${hname})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} ${hname} matches forbidden: ${regex})"
        FAIL=$((FAIL + 1))
    fi
}

# header_absent <name> <path> <header>
header_absent() {
    local name="$1" path="$2" hname="$3"
    local headers
    headers="$(response_headers "$path")"
    if contains $'\n'"${headers,,}" $'\n'"${hname,,}:"; then
        red "FAIL  ${name} (${path} must not carry ${hname})"
        FAIL=$((FAIL + 1))
    else
        green "PASS  ${name} (${path} has no ${hname})"
        PASS=$((PASS + 1))
    fi
}

# redirect <name> <path> <expected-code> <expected-location>
redirect() {
    local name="$1" path="$2" expected="$3" location="$4"
    local response code target
    response="$(curl -s -D - -o /dev/null "${BASE}${path}" | tr -d '\r')"
    code="$(printf '%s' "$response" | awk 'NR==1{print $2}')"
    target="$(printf '%s' "$response" | awk 'tolower($1)=="location:"{print $2}')"
    if [ "$code" = "$expected" ] && [ "$target" = "$location" ]; then
        green "PASS  ${name} (${path} -> ${code} ${target})"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${path} -> ${code} ${target}, expected ${expected} ${location})"
        FAIL=$((FAIL + 1))
    fi
}

# laravel_reached <name> <method> <path>
# Proves a request was answered by Laravel and not by the static frontend
# fallback: the static frontend never sets a cookie, and its fallback is a 404.
# The concrete status (419 for an unauthenticated POST without a CSRF token) is
# reported as evidence but is not required.
laravel_reached() {
    local name="$1" method="$2" path="$3"
    local headers code
    headers="$(curl -s -X "$method" -D - -o /dev/null "${BASE}${path}" | tr -d '\r')"
    code="$(printf '%s' "$headers" | awk 'NR==1{print $2}')"
    if [ "$code" != "404" ] && contains "${headers,,}" "set-cookie:"; then
        green "PASS  ${name} (${method} ${path} -> ${code}, answered by Laravel)"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (${method} ${path} -> ${code}, not answered by Laravel)"
        FAIL=$((FAIL + 1))
    fi
}

# parallel_api <name> <path...>
# Fires every path at once from this one client, the way a page load does, and
# requires each to answer 200 or 404 (404 = nothing published yet); a 5xx or a
# 429 fails. The rate limiter's counter row for this client is shared by all of
# them. The deterministic reproduction of the limiter deadlock (counter rows
# aged past expiry, many rounds) is infra/validation/limiter-burst.sh.
parallel_api() {
    local name="$1" path codes code bad=""
    shift
    local args=()
    for path in "$@"; do args+=(-o /dev/null "${BASE}${path}"); done
    codes="$(curl -s -Z --parallel-immediate --parallel-max "$#" -w '%{http_code}\n' "${args[@]}" | tr -d '\r')"
    for code in $codes; do
        case "$code" in 200|404) ;; *) bad="${bad} ${code}" ;; esac
    done
    if [ -z "$bad" ] && [ "$(printf '%s\n' "$codes" | grep -c .)" = "$#" ]; then
        green "PASS  ${name} ($# parallel requests, no 5xx/429)"
        PASS=$((PASS + 1))
    else
        red "FAIL  ${name} (unexpected statuses:${bad:- missing responses})"
        FAIL=$((FAIL + 1))
    fi
}

# livewire_runtime: discovers the content-addressed Livewire prefix from the
# real login page instead of copying a hash, then checks the runtime script and
# the technical endpoints behind it.
livewire_runtime() {
    local html script prefix headers body code
    html="$(curl -s "${BASE}/admin/login")"
    script="$(printf '%s' "$html" | grep -oE '/livewire-[^/"]+/livewire(\.min)?\.js(\?[^"]*)?' | head -n 1)"
    script="${script//&amp;/&}"
    if [ -z "$script" ]; then
        red "FAIL  livewire script discovered (/admin/login has no Livewire script)"
        FAIL=$((FAIL + 1))
        return
    fi
    green "PASS  livewire script discovered (${script})"
    PASS=$((PASS + 1))

    headers="$(curl -s -D - -o /tmp/portfolio-smoke-livewire.js "${BASE}${script}" | tr -d '\r')"
    body="$(head -c 2048 /tmp/portfolio-smoke-livewire.js)"
    rm -f /tmp/portfolio-smoke-livewire.js
    code="$(printf '%s' "$headers" | awk 'NR==1{print $2}')"
    if [ "$code" = "200" ] && contains "${headers,,}" "javascript" && ! contains "$body" 'Página no encontrada' && ! contains "$body" '<html'; then
        green "PASS  livewire runtime script (${script} -> 200 javascript)"
        PASS=$((PASS + 1))
    else
        red "FAIL  livewire runtime script (${script} -> ${code}, expected 200 javascript, not the frontend)"
        FAIL=$((FAIL + 1))
    fi

    prefix="$(printf '%s' "$script" | sed -E 's#^(/livewire-[^/]+/).*#\1#')"
    laravel_reached "livewire update reaches Laravel"      POST "${prefix}update"
    laravel_reached "livewire upload reaches Laravel"      POST "${prefix}upload-file"
}

echo "Smoke checking ${BASE}"
echo

echo "-- gateway --"
status  "gateway health"            /__gateway/health         200

echo "-- localized shells (direct refresh) --"
status  "spanish shell"             /                         200
body    "spanish shell is es"       /                         '<html lang="es">'
body    "spanish canonical"         /                         '<link rel="canonical" href="https://lucianogonzalez.dev/">'
status  "english shell"             /en                       200
body    "english shell is en"       /en                       '<html lang="en">'
body    "english canonical"         /en                       '<link rel="canonical" href="https://lucianogonzalez.dev/en">'

echo "-- canonical redirects --"
redirect "es redirect"              /es                       308 /
redirect "es slash redirect"        /es/                      308 /
redirect "en slash redirect"        /en/                      308 /en

echo "-- SEO files --"
status  "sitemap"                   /sitemap.xml              200
body    "sitemap urls"              /sitemap.xml              '<loc>https://lucianogonzalez.dev/en</loc>'
status  "robots"                    /robots.txt               200
body    "robots sitemap"            /robots.txt               'Sitemap: https://lucianogonzalez.dev/sitemap.xml'

echo "-- indexation readiness --"
# Repository-side readiness for Search Console (docs/runbooks/SEARCH_CONSOLE.md).
# These checks prove what the application serves; they say nothing about whether
# Google has indexed anything.
robots_body="$(curl -s "${BASE}/robots.txt")"
if contains "$robots_body" 'User-agent: *' && contains "$robots_body" 'Allow: /' && ! contains "${robots_body,,}" 'disallow'; then
    green "PASS  robots allows all crawlers (no Disallow)"
    PASS=$((PASS + 1))
else
    red "FAIL  robots allows all crawlers (robots.txt must allow / and carry no Disallow)"
    FAIL=$((FAIL + 1))
fi
# Google accepts both XML media types for a sitemap; the static server sends text/xml.
sitemap_type="$(curl -s -o /dev/null -w '%{content_type}' "${BASE}/sitemap.xml")"
if [[ "${sitemap_type,,}" == application/xml* || "${sitemap_type,,}" == text/xml* ]]; then
    green "PASS  sitemap is xml (${sitemap_type})"
    PASS=$((PASS + 1))
else
    red "FAIL  sitemap is xml (/sitemap.xml content type: ${sitemap_type})"
    FAIL=$((FAIL + 1))
fi
sitemap_body="$(curl -s "${BASE}/sitemap.xml")"
sitemap_ok=1
for loc in 'https://lucianogonzalez.dev/' 'https://lucianogonzalez.dev/en'; do
    [ "$(printf '%s\n' "$sitemap_body" | grep -c "<loc>${loc}</loc>")" = "1" ] || sitemap_ok=0
done
# Reciprocal alternates: each of the two URLs lists the same three alternates,
# so every alternate appears exactly twice in the whole sitemap.
for alt in 'hreflang="es" href="https://lucianogonzalez.dev/"' 'hreflang="en" href="https://lucianogonzalez.dev/en"' 'hreflang="x-default" href="https://lucianogonzalez.dev/"'; do
    [ "$(printf '%s\n' "$sitemap_body" | grep -c "rel=\"alternate\" ${alt}")" = "2" ] || sitemap_ok=0
done
if [ "$sitemap_ok" = "1" ] && [ "$(printf '%s\n' "$sitemap_body" | grep -c '<loc>')" = "2" ]; then
    green "PASS  sitemap lists / and /en with reciprocal hreflang and x-default"
    PASS=$((PASS + 1))
else
    red "FAIL  sitemap lists / and /en with reciprocal hreflang and x-default"
    FAIL=$((FAIL + 1))
fi
for p in / /en; do
    html="$(curl -s "${BASE}${p}")"
    if contains "$html" '<link rel="alternate" hreflang="es" href="https://lucianogonzalez.dev/">' \
        && contains "$html" '<link rel="alternate" hreflang="en" href="https://lucianogonzalez.dev/en">' \
        && contains "$html" '<link rel="alternate" hreflang="x-default" href="https://lucianogonzalez.dev/">'; then
        green "PASS  hreflang es/en/x-default in the document (${p})"
        PASS=$((PASS + 1))
    else
        red "FAIL  hreflang es/en/x-default in the document (${p})"
        FAIL=$((FAIL + 1))
    fi
    header_absent "frontend document has no X-Robots-Tag" "$p" 'X-Robots-Tag'
    if contains "${html,,}" 'name="robots"' && ! contains "${html,,}" 'noindex'; then
        green "PASS  robots meta allows indexing, no noindex (${p})"
        PASS=$((PASS + 1))
    else
        red "FAIL  robots meta allows indexing, no noindex (${p})"
        FAIL=$((FAIL + 1))
    fi
    # Structured data: the JSON-LD block must parse and describe Person + WebSite.
    ld="$(printf '%s' "$html" | tr -d '\n' | sed -n 's#.*<script type="application/ld+json">\(.*\)#\1#p' | sed 's#</script>.*##')"
    ld_types=""
    ld_unparsed=0
    if command -v node >/dev/null 2>&1; then
        ld_types="$(printf '%s' "$ld" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{console.log(JSON.parse(d)["@graph"].map(n=>n["@type"]).sort().join(" "))}catch(e){}})' 2>/dev/null)"
    elif command -v python3 >/dev/null 2>&1; then
        ld_types="$(printf '%s' "$ld" | python3 -c 'import json,sys; print(" ".join(sorted(n["@type"] for n in json.load(sys.stdin)["@graph"])))' 2>/dev/null)"
    else
        echo "NOTE  no node/python3: JSON-LD is only checked for its @type markers (${p})"
        contains "$ld" '"@type":"Person"' && contains "$ld" '"@type":"WebSite"' && { ld_types="Person WebSite"; ld_unparsed=1; }
    fi
    ld_types="${ld_types//$'\r'/}"
    if [ "$ld_types" = "Person WebSite" ] && [ "$ld_unparsed" = "1" ]; then
        green "PASS  JSON-LD markers present (unparsed) for Person + WebSite (${p})"
        PASS=$((PASS + 1))
    elif [ "$ld_types" = "Person WebSite" ]; then
        green "PASS  JSON-LD parses as Person + WebSite (${p})"
        PASS=$((PASS + 1))
    else
        red "FAIL  JSON-LD parses as Person + WebSite (${p}: got '${ld_types}')"
        FAIL=$((FAIL + 1))
    fi
done

# A crawler user agent must get exactly what everyone else gets: same status and
# same body. Nothing in this repository blocks or varies by user agent.
GOOGLEBOT_UA='Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
digest() { if command -v sha256sum >/dev/null 2>&1; then sha256sum; else shasum -a 256; fi; }
for p in / /en /sitemap.xml /robots.txt; do
    plain="$(curl -s -w '\n%{http_code}' "${BASE}${p}" | digest)"
    bot="$(curl -s -w '\n%{http_code}' -A "$GOOGLEBOT_UA" "${BASE}${p}" | digest)"
    code="$(curl -s -o /dev/null -w '%{http_code}' -A "$GOOGLEBOT_UA" "${BASE}${p}")"
    if [ "$code" = "200" ] && [ "$plain" = "$bot" ]; then
        green "PASS  Googlebot user agent gets the same status and body (${p})"
        PASS=$((PASS + 1))
    else
        red "FAIL  Googlebot user agent gets the same status and body (${p} -> ${code})"
        FAIL=$((FAIL + 1))
    fi
done

echo "-- favicon --"
status  "favicon.ico"               /favicon.ico              200
status  "favicon 32"                /favicon-32x32.png        200
status  "favicon 16"                /favicon-16x16.png        200
status  "apple touch icon"          /apple-touch-icon.png     200

echo "-- social card --"
status  "social image"              /social/luciano-gonzalez-social.jpg 200
header  "social image is jpeg"      /social/luciano-gonzalez-social.jpg 'Content-Type: image/jpeg'
body    "spanish og:image"          /                         'og:image" content="https://lucianogonzalez.dev/social/luciano-gonzalez-social.jpg"'
body    "english og:image"          /en                       'og:image" content="https://lucianogonzalez.dev/social/luciano-gonzalez-social.jpg"'

echo "-- not found --"
status  "unknown page"              /this-page-does-not-exist 404
body    "unknown page body"         /this-page-does-not-exist 'Página no encontrada'
header  "unknown page noindex"      /this-page-does-not-exist 'X-Robots-Tag: noindex, nofollow'
status  "missing asset"             /assets/does-not-exist.js 404
status  "missing media"             /media/does-not-exist.mp4 404
status  "development path is gone"  /src/main.tsx             404

echo "-- runtime configuration --"
# Analytics OFF is a 200 with body {} (never a 404, so the browser console stays
# clean); ON carries the umami entry. Either way it is never cacheable.
status  "runtime-config is 200"     /runtime-config.json      200
header  "runtime-config json"       /runtime-config.json      'Content-Type: application/json'
header  "runtime-config no-store"   /runtime-config.json      'Cache-Control: no-store'
header  "runtime-config noindex"    /runtime-config.json      'X-Robots-Tag: noindex, nofollow'

echo "-- api --"
status  "api version"               /api/v1                   200
body    "api version payload"       /api/v1                   '"version":"v1"'
header  "api noindex"               /api/v1                   'X-Robots-Tag: noindex, nofollow'
# A freshly deployed site has nothing published yet, so the localized public
# endpoints legitimately answer 404 with the documented error envelope until an
# administrator publishes content. Both states satisfy the contract.
status_any "api spanish profile"    /api/v1/es/profile        200 404
status_any "api english profile"    /api/v1/en/profile        200 404
status_any "api spanish site"       /api/v1/es/site           200 404
status_any "api english site"       /api/v1/en/site           200 404
status_any "api projects"           /api/v1/es/projects       200 404
status_any "api technologies"       /api/v1/es/technologies   200 404
status_any "api experiences"        /api/v1/es/experiences    200 404
status_any "api work cases"         /api/v1/es/work-cases     200 404
body    "api error envelope"        /api/v1/es/nope           '"code":"not_found"'
status  "api unsupported locale"    /api/v1/fr/profile        404
status  "api unknown resource"      /api/v1/es/nope           404
status  "laravel health"            /up                       200
parallel_api "parallel page-load burst (one client)" \
    /api/v1/es/profile /api/v1/es/site /api/v1/es/experiences \
    /api/v1/es/work-cases /api/v1/es/projects /api/v1/es/technologies \
    /api/v1/en/profile /api/v1/en/site /api/v1/en/experiences \
    /api/v1/en/work-cases /api/v1/en/projects /api/v1/en/technologies

echo "-- managed media and CV downloads --"
# These follow publication state: 200 once an administrator has published the
# document, 404 while it is still a draft. A draft must never leak, so any
# other status is a failure.
status_any "spanish CV"             /cv/luciano-gonzalez-es.pdf 200 404
status_any "english CV"             /cv/luciano-gonzalez-en.pdf 200 404
status  "unknown managed media"     /storage/does-not-exist.png 404

echo "-- administration --"
# /admin must answer and must not serve the panel to an anonymous visitor.
status  "admin requires auth"       /admin                    302
header  "admin noindex"             /admin                    'X-Robots-Tag: noindex, nofollow'
status  "admin login page"          /admin/login              200

echo "-- livewire runtime --"
livewire_runtime

echo "-- security headers --"
PERMISSIONS_POLICY='camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), magnetometer=(), gyroscope=(), accelerometer=(), display-capture=()'
ADMIN_CSP="frame-ancestors 'none'; object-src 'none'; base-uri 'self'"
# Every gateway response carries the baseline, whatever the status or upstream.
for p in / /en /api/v1 /admin/login /cv/luciano-gonzalez-es.pdf /does-not-exist-xyz /__gateway/health; do
    header_equals "nosniff"             "$p" 'X-Content-Type-Options'     'nosniff'
    header_equals "referrer policy"     "$p" 'Referrer-Policy'            'strict-origin-when-cross-origin'
    header_equals "frame options"       "$p" 'X-Frame-Options'            'DENY'
    header_equals "permissions policy"  "$p" 'Permissions-Policy'         "$PERMISSIONS_POLICY"
    header_equals "opener policy"       "$p" 'Cross-Origin-Opener-Policy' 'same-origin'
    header_absent "no HSTS at gateway"  "$p" 'Strict-Transport-Security'
done
# The admin family only gets the restricted CSP (Livewire/Alpine need eval).
header_equals "admin csp"               /admin/login 'Content-Security-Policy' "$ADMIN_CSP"
header_equals "admin root csp"          /admin       'Content-Security-Policy' "$ADMIN_CSP"
# The frontend carries its own (stricter) CSP, never the admin one; that CSP is
# asserted in the next section.
header_not_value "frontend lacks admin csp" /        'Content-Security-Policy' "$ADMIN_CSP"
header_absent "api has no csp"          /api/v1      'Content-Security-Policy'

echo "-- frontend content security policy --"
# Analytics may be ON when this script runs against an analytics runtime, so the
# third-party origin is only forbidden when /runtime-config.json is the empty
# object {} (analytics off).
analytics_state="$(curl -s "${BASE}/runtime-config.json" | tr -d '[:space:]')"
FRONTEND_CSP_RE="^default-src 'self'; script-src 'self'( https?://[A-Za-z0-9.:-]+)?; connect-src 'self'( https?://[A-Za-z0-9.:-]+)?; img-src 'self' data:; font-src 'self'; media-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'$"
for p in / /en /does-not-exist-xyz; do
    header_matches "frontend csp shape"    "$p" 'Content-Security-Policy' "$FRONTEND_CSP_RE"
    header_lacks   "frontend csp no unsafe" "$p" 'Content-Security-Policy' "unsafe-inline|unsafe-eval"
    if [ "$analytics_state" = "{}" ]; then
        header_lacks "frontend csp no third party (analytics off)" "$p" 'Content-Security-Policy' "https?://"
    fi
done
# Baseline headers, each exactly once, on redirects and static runtime files too.
for p in /es /en/ /robots.txt /runtime-config.json /theme-init.js /noscript.css; do
    header_equals "nosniff"             "$p" 'X-Content-Type-Options'     'nosniff'
    header_equals "referrer policy"     "$p" 'Referrer-Policy'            'strict-origin-when-cross-origin'
    header_equals "frame options"       "$p" 'X-Frame-Options'            'DENY'
    header_equals "permissions policy"  "$p" 'Permissions-Policy'         "$PERMISSIONS_POLICY"
    header_equals "opener policy"       "$p" 'Cross-Origin-Opener-Policy' 'same-origin'
    header_absent "no HSTS at gateway"  "$p" 'Strict-Transport-Security'
done
status  "pre-paint theme script"    /theme-init.js            200
status  "noscript stylesheet"       /noscript.css             200
body    "shell loads theme script"  /                         '<script src="/theme-init.js"></script>'
body    "english shell loads theme script" /en                '<script src="/theme-init.js"></script>'

livewire_headers() {
    local html script prefix
    html="$(curl -s "${BASE}/admin/login")"
    script="$(printf '%s' "$html" | grep -oE '/livewire-[^/"]+/livewire(\.min)?\.js' | head -n 1)"
    prefix="$(printf %s "$script" | sed -E "s#^(/livewire-[^/]+/).*#\1#")"
    if [ -z "$prefix" ]; then
        red "FAIL  livewire csp (no Livewire prefix discovered)"
        FAIL=$((FAIL + 1))
        return
    fi
    header_equals "livewire asset csp"     "$script"                 'Content-Security-Policy' "$ADMIN_CSP"
    header_equals "livewire update csp"    "${prefix}update"         'Content-Security-Policy' "$ADMIN_CSP"
    header_equals "livewire asset nosniff" "$script"                 'X-Content-Type-Options'  'nosniff'
}
livewire_headers

echo "-- server identity (Apache must not be disclosed) --"
# Error pages generated by Apache itself (not Laravel) carry the signature unless
# ServerTokens/ServerSignature are hardened; TRACE must be refused.
no_identity_body() { # name path [curl-args...]
    local name="$1" path="$2" code body
    shift 2
    body="$(curl -s -o - -w '
%{http_code}' "$@" "${BASE}${path}")"
    code="${body##*$'
'}"
    if [ "$code" = "200" ]; then
        red "FAIL  ${name} (${path} -> 200, expected an error page)"
        FAIL=$((FAIL + 1))
    elif contains "$body" "Apache" || contains "$body" "Debian" || contains "$body" "Server at"; then
        red "FAIL  ${name} (${path} -> ${code}, body discloses the server identity)"
        FAIL=$((FAIL + 1))
    else
        green "PASS  ${name} (${path} -> ${code}, no server identity in the body)"
        PASS=$((PASS + 1))
    fi
}
no_identity_header() { # name path
    local hdrs
    hdrs="$(curl -s -o /dev/null -D - "${BASE}$2")"
    if contains "$hdrs" "Apache" || contains "$hdrs" "Debian"; then
        red "FAIL  $1 ($2 -> a response header discloses Apache/Debian)"
        FAIL=$((FAIL + 1))
    else
        green "PASS  $1 ($2 -> no Apache/Debian in the response headers)"
        PASS=$((PASS + 1))
    fi
}
no_identity_body "apache 405 page (TRACE)"       /admin/login -X TRACE
no_identity_body "apache 403 page (storage dir)"  /storage/
no_identity_body "apache 403 page (storage subdir)" /storage/profiles/
no_identity_header "api headers"   /api/v1
no_identity_header "admin headers" /admin/login
no_identity_header "cv headers"    /cv/luciano-gonzalez-es.pdf

echo "-- scroll media --"
status  "scroll video v4"           /media/scroll/ink-tree-network-v4.mp4         200
status  "scroll poster v4"          /media/scroll/ink-tree-network-v4-poster.webp 200
header  "scroll video cache-control"  /media/scroll/ink-tree-network-v4.mp4 'Cache-Control: public, max-age=86400'
header  "scroll poster cache-control" /media/scroll/ink-tree-network-v4-poster.webp 'Cache-Control: public, max-age=86400'

echo
echo "passed: ${PASS}  failed: ${FAIL}"
[ "$FAIL" -eq 0 ]
