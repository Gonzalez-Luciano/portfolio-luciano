# Rendimiento v1.0.0

## Línea base v0.9.2

### Método

- Origen: tag `v0.9.2` (commit `bca7fb2`), construido desde un worktree temporal con `compose.production.yaml`.
- Entorno: proyecto Docker desechable `portfolio-v1-baseline`, gateway en `127.0.0.1:28000`, secretos sintéticos generados por ejecución (no versionados). Se eliminó con `down -v`.
- Se ejecutó `php artisan migrate --force` (como `www-data`). La base de datos quedó vacía, sin contenido: la API devuelve vacío/404, por lo que Lighthouse mide el shell y la escena de video, no una página con contenido publicado.
- Herramienta: Lighthouse 13.7.0 (`pnpm dlx lighthouse@13.7.0`), Chrome 158.0.8127.108 headless, Node v24.14.1. Móvil con la configuración por defecto; escritorio con `--preset=desktop`. Una sola ejecución por página/perfil.
- Fecha: 2026-12-08. Medición local en Windows 11 (Docker Desktop), sin red real: los valores son una referencia relativa para comparar contra v1.0.0, no valores de producción.

### Resultados Lighthouse

| Página | Perfil | Performance | Accessibility | Best Practices | SEO | LCP | CLS | TBT | JS transferido (B) | Total transferido (B) |
|---|---|---|---|---|---|---|---|---|---|---|
| `/` | Móvil | 84 | 96 | 96 | 100 | 3,9 s | 0,004 | 240 ms | 350 889 | 2 825 297 |
| `/` | Escritorio | 99 | 96 | 96 | 100 | 0,8 s | 0,001 | 0 ms | 350 889 | 2 825 297 |
| `/en` | Móvil | 88 | 96 | 96 | 100 | 3,9 s | 0,004 | 0 ms | 350 889 | 2 825 277 |
| `/en` | Escritorio | 99 | 96 | 96 | 100 | 0,8 s | 0,001 | 0 ms | 350 889 | 5 153 780 |

Notas:

- JS transferido = suma de `transferSize` de los recursos de tipo Script en `network-requests`; total = suma de todos los recursos (`total-byte-weight`).
- `/en` escritorio transfirió 5 153 780 B, unos 2,33 MB más que las demás (aprox. el tamaño del MP4): el video se descargó dos veces en esa ejecución. No se investigó la causa; conviene revisarlo al medir v1.0.0.
- La variación de TBT y Performance entre `/` y `/en` en móvil (240 ms frente a 0 ms) es ruido de una sola ejecución, no una diferencia entre páginas.

### Tamaños del build v0.9.2 (`/srv/www` de la imagen web, `du -b`)

| Archivo | Bytes |
|---|---|
| `assets/main-D1h7j6He.js` | 350 563 |
| `assets/main-BxXxbGL7.css` | 22 011 |
| Fuentes (`assets/*.woff2` y `.woff`, 14 archivos) | 313 988 (detalle abajo) |
| `media/scroll/ink-tree-network-v4.mp4` (video V4) | 2 328 248 |
| `media/scroll/ink-tree-network-v4-poster.webp` (poster V4) | 14 012 |
| Total del directorio publicado | 3 139 164 |

Fuentes (bytes): fraunces latin-ext italic 40 528, latin-ext normal 33 584, latin italic 45 656, latin normal 36 620, vietnamese italic 12 948, vietnamese normal 11 572; IBM Plex Mono 400 woff 13 144 / woff2 14 708, 500 woff 13 156 / woff2 14 888; Instrument Sans 400 woff 21 240 / woff2 16 860, 600 woff2 17 408 / woff 21 676.
