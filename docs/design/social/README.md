# Social card (Open Graph / Twitter)

Composed card "A - Editorial portrait", 1200x630 JPEG.

## Re-render

```
cd web
pnpm exec playwright install chromium   # once
pnpm render:social                      # optional: --source <path> --out <path>
```

Template: `card.html`. Renderer: `web/scripts/render-social-card.mjs` (Playwright Chromium, deviceScaleFactor 1). Manual developer tool, not part of CI or the image build.

## Transformation record

- Source: `portrait-source.jpg` (byte-identical copy of the original portrait), 1254x1254, sha256 `4849e17a6c5fe812056272200cd1deb837227e2988a28451170c1311904fc77e`.
- Transformation: uniform scale 630/1254 = 0.5024 into a 630x630 panel on the right. Crop box: none (full frame kept, `object-fit: cover` on a square). No filters, retouching or background replacement.
- Text: Fraunces Variable, Instrument Sans, IBM Plex Mono (self-hosted from `web/node_modules/@fontsource*`); colors canvas #F5EFE6, ink #2D251B, muted #665244, accent #9A4E2A. Sprout/landscape line reuses the hill strokes of `SceneBackdrop`.
- Output: `web/public/social/luciano-gonzalez-social.jpg`, JPEG quality 88, 1200x630, no EXIF/APP1, 89777 bytes, sha256 `ab7b94afb8fc14f6793468041547627ccd46c682cd969da967462ccf9bab0d4c`.
- Tool: @playwright/test 1.65.2, Chromium headless shell 159.0.8154.6.
