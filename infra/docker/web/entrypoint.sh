#!/bin/sh
# Materializes the optional public runtime configuration consumed by
# GET /runtime-config.json and derives the Content-Security-Policy.
#
# The same image digest must be reconfigurable without a rebuild, tag or
# release, so these values are read from the environment at container start and
# never baked into the Vite build. They are public values, not secrets.
#
# Analytics is unambiguously OFF unless BOTH values are present and valid:
# a partial or malformed configuration writes the empty object `{}`, which the
# static runtime serves as 200 application/json with Cache-Control: no-store
# (never a 404, so the browser console stays clean). The client treats any
# document without a complete `umami` entry as analytics OFF.
set -eu

# PORTFOLIO_WEB_ROOT exists so infra/validation/test-web-entrypoint.sh can run
# this exact script in a throwaway directory; the image never sets it.
target="${PORTFOLIO_WEB_ROOT:-/srv/www}/runtime-config.json"
tracker_url="${UMAMI_TRACKER_URL:-}"
website_id="${UMAMI_WEBSITE_ID:-}"

nil_uuid="00000000-0000-0000-0000-000000000000"
uuid_pattern='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
tracker_pattern='^https?://[!-~]+$'
# The origin is interpolated into the CSP, so it is restricted to hostname
# characters and an optional port: no ';', ',', spaces, quotes or IPv6 brackets.
origin_pattern='^https?://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?$'

# Origin (scheme://host[:port]) the Content-Security-Policy must allow when, and
# only when, analytics is ON. Empty means the policy has no third-party origin.
csp_origin=""
tracker_origin="$(printf '%s' "$tracker_url" | sed -E 's#^(https?://[^/?\#]*).*#\1#')"

# grep is line-based, so a value such as "https://ok.example<LF>; script-src *"
# would pass its patterns on the first line. Control characters (LF, CR, TAB,
# ...) are therefore rejected up front, comparing the value with a copy stripped
# of them: any difference (command substitution only strips trailing LF from the
# stripped copy, never from the original) means the value is unsafe. Fail closed.
has_control_chars() {
    [ "$(printf '%s' "$1" | tr -d '[:cntrl:]')" != "$1" ]
}

# Valid ports are 1-65535 (the browser URL parser rejects larger ones). Only
# tests a port when the origin's authority actually carries one: a portless
# origin such as https://host has no digits-only suffix after the last colon.
port_out_of_range() {
    authority="${1#*://}"
    case "$authority" in
        *:*) port="${authority##*:}" ;;
        *) return 1 ;;
    esac
    case "$port" in
        '' | *[!0-9]*) return 0 ;;
    esac
    [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]
}

analytics_off() {
    csp_origin=""
    temporary="${target}.tmp"
    printf '{}\n' >"$temporary"
    mv "$temporary" "$target"
    echo "portfolio-web: analytics OFF ($1)" >&2
}

if [ -z "$tracker_url" ] || [ -z "$website_id" ]; then
    analytics_off "runtime configuration not supplied"
elif has_control_chars "$tracker_url" || has_control_chars "$website_id"; then
    analytics_off "runtime configuration contains control characters"
elif [ "${#tracker_url}" -gt 2048 ]; then
    analytics_off "UMAMI_TRACKER_URL is longer than 2048 characters"
elif ! printf '%s' "$tracker_url" | grep -Eq "$tracker_pattern"; then
    analytics_off "UMAMI_TRACKER_URL is not an http(s) URL"
elif printf '%s' "$tracker_url" | grep -q '["\]'; then
    analytics_off "UMAMI_TRACKER_URL contains an unsupported character"
elif printf '%s' "$tracker_url" | grep -q '@'; then
    # The browser-side parser rejects a tracker URL carrying credentials, so
    # writing one here would publish a file the client silently discards.
    analytics_off "UMAMI_TRACKER_URL must not embed credentials"
elif ! printf '%s' "$tracker_origin" | grep -Eq "$origin_pattern"; then
    analytics_off "UMAMI_TRACKER_URL host is not a plain hostname[:port]"
elif port_out_of_range "$tracker_origin"; then
    analytics_off "UMAMI_TRACKER_URL port is out of range"
elif ! printf '%s' "$website_id" | grep -Eq "$uuid_pattern"; then
    analytics_off "UMAMI_WEBSITE_ID is not a UUID"
elif [ "$website_id" = "$nil_uuid" ]; then
    analytics_off "UMAMI_WEBSITE_ID is the nil UUID"
else
    # Written to a sibling temporary file and renamed so a reader never
    # observes a partially written configuration.
    temporary="${target}.tmp"
    printf '{"umami":{"trackerUrl":"%s","websiteId":"%s"}}\n' "$tracker_url" "$website_id" >"$temporary"
    mv "$temporary" "$target"
    csp_origin="$tracker_origin"
    echo "portfolio-web: analytics ENABLED" >&2
fi

# Exported so the web server reads them at runtime ({env.*} in the Caddyfile):
# the same image digest serves analytics ON and OFF. The whole policy is built
# here so an empty origin cannot leave stray separators in the header.
origin_suffix=""
[ -n "$csp_origin" ] && origin_suffix=" ${csp_origin}"
PORTFOLIO_CSP_ANALYTICS_ORIGIN="$csp_origin"
PORTFOLIO_CSP="default-src 'self'; script-src 'self'${origin_suffix}; connect-src 'self'${origin_suffix}; img-src 'self' data:; font-src 'self'; media-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
export PORTFOLIO_CSP_ANALYTICS_ORIGIN PORTFOLIO_CSP

exec "$@"
