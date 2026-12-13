#!/usr/bin/env bash
# Generate tiny SYNTHETIC assets for the disposable-runtime content fixture.
#
# Nothing here is a real photo, CV or personal data: the images are solid
# colour PNGs embedded as base64 and the PDFs are one-line placeholder pages.
# Needs only bash, base64, printf and wc (Git Bash friendly).
#
# Usage: make-assets.sh <output-dir>
# Writes: photo.png gallery.png icon.png cv-es.pdf cv-en.pdf
set -euo pipefail

OUT="${1:?usage: make-assets.sh <output-dir>}"
mkdir -p "$OUT"

# 64x64, 96x54 and 32x32 solid-colour 8-bit RGB PNGs.
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsMtpCDMZ1Qi+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELgugBYFLOrg9RAAAAABJRU5ErkJggg==' | base64 -d >"$OUT/photo.png"
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAGAAAAA2CAIAAAC3LQuFAAAAXUlEQVR42u3QMQ0AAAgDsKlDDkoQjQM+viZV0NQ0hygQJEiQIEGCBAlCkCBBggQJEiQIQYIECRIkSJAgBAkSJEiQIEGCBCFIkCBBggQJEoQgQYIECRIkSBCCBAn6tbpzUXgIws+DAAAAAElFTkSuQmCC' | base64 -d >"$OUT/gallery.png"
printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR42mM4UWFDU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAFhN8EwEYLp/AAAAAElFTkSuQmCC' | base64 -d >"$OUT/icon.png"

# make_pdf <file> <text>: one-page PDF 1.4 with a correct xref table.
make_pdf() {
    local file="$1" text="$2" body offsets=() obj stream xref_at i
    body=$'%PDF-1.4\n'
    add_obj() { offsets+=("${#body}"); body+="$1"$'\n'; }
    stream="BT /F1 18 Tf 36 96 Td (${text}) Tj ET"
    add_obj "1 0 obj"$'\n'"<< /Type /Catalog /Pages 2 0 R >>"$'\n'"endobj"
    add_obj "2 0 obj"$'\n'"<< /Type /Pages /Kids [3 0 R] /Count 1 >>"$'\n'"endobj"
    add_obj "3 0 obj"$'\n'"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"$'\n'"endobj"
    add_obj "4 0 obj"$'\n'"<< /Length ${#stream} >>"$'\n'"stream"$'\n'"${stream}"$'\n'"endstream"$'\n'"endobj"
    add_obj "5 0 obj"$'\n'"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"$'\n'"endobj"
    xref_at="${#body}"
    body+="xref"$'\n'"0 6"$'\n'"0000000000 65535 f "$'\n'
    for i in 0 1 2 3 4; do
        body+="$(printf '%010d 00000 n ' "${offsets[$i]}")"$'\n'
    done
    body+="trailer"$'\n'"<< /Size 6 /Root 1 0 R >>"$'\n'"startxref"$'\n'"${xref_at}"$'\n'"%%EOF"$'\n'
    printf '%s' "$body" >"$file"
}

make_pdf "$OUT/cv-es.pdf" "Synthetic CV (es) - fixture only"
make_pdf "$OUT/cv-en.pdf" "Synthetic CV (en) - fixture only"

echo "Synthetic assets written to $OUT"
