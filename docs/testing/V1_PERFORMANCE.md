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

## Resultados v1.0.0

### Método

- Origen: rama `feat/v1.0.0-release-readiness` (HEAD `77a6925`, candidata a v1.0.0), construida con `compose.production.yaml` como proyecto Docker desechable `portfolio-v1-perf`, gateway en `127.0.0.1:28400`, secretos aleatorios en un archivo de entorno fuera del repositorio (eliminado al final). Migración con `php artisan migrate --force` como `www-data`. No se tocó ningún otro proyecto ni producción.
- Misma herramienta y versión que la línea base: Lighthouse 13.7.0 (`pnpm dlx lighthouse@13.7.0`), Chrome 158.0.8127.108 headless, Node v24.14.1; móvil por defecto, escritorio con `--preset=desktop`. Fecha: 2026-12-09.
- Fase 1: base de datos vacía (misma condición que la línea base; shell + escena). Fase 2: tras `infra/validation/seed-synthetic.sh portfolio-v1-perf` (contenido sintético publicado: perfil, 1 proyecto, 1 tecnología, 1 experiencia, 1 caso, CV, foto; llamadas reales a la API e imagen). Tres ejecuciones por página/perfil/fase (24 en total), mediana y mín-máx. Las tablas muestran la mediana; el rango se indica donde no es trivial.
- Los valores son referencia relativa en una sola máquina; no son valores de producción ni se persiguen como objetivo.

### Fase 1 (BD vacía): resultados Lighthouse

| Página | Perfil | Performance | Accessibility | Best Practices | SEO | LCP | CLS | TBT | JS transferido (B) | Total transferido (B) |
|---|---|---|---|---|---|---|---|---|---|---|
| `/` | Móvil | 87 (87-87) | 96 | 96 | 100 | 4,06 s (4,060-4,065) | 0,0037 | 0 ms | 351 888 | 2 832 818 |
| `/` | Escritorio | 100 (100-100) | 96 | 96 | 100 | 0,81 s (0,78-0,82) | 0,0008 | 0 ms | 351 888 | 2 832 816 (5 161 647 en 1 de 3) |
| `/en` | Móvil | 87 (87-87) | 96 | 96 | 100 | 4,06 s (4,061-4,062) | 0,0037 | 0 ms | 351 888 | 5 161 627 (2 832 798 en 1 de 3) |
| `/en` | Escritorio | 100 (100-100) | 96 | 96 | 100 | 0,81 s (0,810-0,813) | 0,0008 | 0 ms | 351 888 | 5 161 627 (3 de 3) |

Todas las ejecuciones hicieron 20 peticiones. JS transferido idéntico en las 12 ejecuciones. La variabilidad de rendimiento entre ejecuciones es prácticamente nula salvo el total transferido, que depende de la doble descarga del video (ver abajo).

### Delta fase 1 frente a la línea base v0.9.2

| Página / perfil | Performance | LCP | TBT | JS transferido | Total transferido |
|---|---|---|---|---|---|
| `/` móvil | 84 a 87 (+3) | 3,9 a 4,06 s (+4 %) | 240 a 0 ms | 350 889 a 351 888 B (+0,3 %) | 2 825 297 a 2 832 818 B (+0,3 %) |
| `/` escritorio | 99 a 100 (+1) | 0,8 a 0,81 s (+1 %) | 0 a 0 ms | +0,3 % | 2 825 297 a 2 832 816 B (+0,3 %) |
| `/en` móvil | 88 a 87 (-1) | 3,9 a 4,06 s (+4 %) | 0 a 0 ms | +0,3 % | 2 825 277 a 5 161 627 B (doble descarga completa, ver abajo) |
| `/en` escritorio | 99 a 100 (+1) | 0,8 a 0,81 s (+1 %) | 0 a 0 ms | +0,3 % | 5 153 780 a 5 161 627 B (+0,15 %) |

Ninguna métrica de LCP, TBT ni JS empeora más del 10 %. Las diferencias de Performance en móvil (84/88 frente a 87) entran en el ruido de una sola ejecución de la línea base (TBT 240 ms en esa única ejecución, 0 ms en las demás y en las 6 de v1.0.0). Con una sola ejecución de línea base no se puede afirmar mejora.

Causas de las pequeñas diferencias de bytes (no son regresiones):

- JS +999 B: el bundle principal es 574 B más pequeño (349 989 frente a 350 563 B), pero se añade `theme-init.js` (652 B, B6) como petición Script separada y su cabecera. La memoización de `App.tsx` (C1) no aumentó el bundle medible.
- Total +7,5 KB: `theme-init.js` más cabeceras de respuesta algo mayores (CSP, Permissions-Policy, COOP, etc., en cada una de las respuestas); el peso de cabeceras no se aisló por separado. `noscript.css` solo se pide sin JavaScript, no aparece en estas ejecuciones.

### Hallazgo: doble descarga del video (anomalía de `/en` escritorio)

Reproducida y explicada. No es específica de `/en` ni de escritorio: en las 24 ejecuciones (ambas fases, ambas páginas, ambos perfiles) el MP4 V4 se pidió exactamente dos veces. Lo que varía es el tamaño transferido de la segunda petición:

| Petición | Tipo (CDP/Lighthouse) | Estado | Cabecera Range | Transferido | Iniciador |
|---|---|---|---|---|---|
| 1 | Media (elemento `<video>`) | 206 | `bytes=0-` | 2 328 882 B | navegador (elemento de medios) |
| 2 | Fetch | 200 | ninguna | 2 329 302 B en 12 de 24 ejecuciones; 473 B en las otras 12 | script `main-*.js` (`fetch(videoSrc)` de `useVideoScrub`, `startBank`) |

- Evidencia: traza CDP en Chromium de Playwright sobre la misma runtime (`/en`): la petición 2 tiene iniciador `script` con pila en `main-Dea2Jk1e.js`, sin `Range`, y se dispara en el evento `load` de la ventana (`startBank`). En 1x la segunda fue 2 329 302 B; en 4x, 473 B (misma página, mismo build): es una carrera de caché, no una diferencia de la página.
- Causa de los 2,33 MB extra: `startBank()` hace `fetch(videoSrc)` completo para construir el banco de frames WebCodecs mientras el `<video>` ya está descargando el mismo archivo por Range. El MP4 se sirve sin `Cache-Control` (solo `ETag` y `Last-Modified`), de modo que si la primera respuesta aún no está en la caché HTTP el fetch vuelve a bajar todo el archivo; si ya está, sale una revalidación de 473 B.
- Confirmación del hallazgo A-1: en esa misma traza, `VideoDecoder.prototype.configure` se llamó 0 veces (con `VideoDecoder` disponible), es decir, la descarga del banco no llega a decodificar nada; el fetch completo no aporta resultado visible y el scrub cae al camino de `video.currentTime`.
- **Actualización 2026-12-13:** la doble descarga quedó resuelta por A-1 (`FRAME_BANK_ENABLED = false` en `useVideoScrub.ts`, que elimina el `fetch(videoSrc)` del banco, y `Cache-Control: public, max-age=86400` en `/media/*`). Lo de abajo es la medición histórica de v0.9.2.
- Impacto: hasta +2,33 MB (+82 %) de transferencia por visita en un perfil de móvil/escritorio reales según la carrera de caché. No afecta a LCP/TBT en estas mediciones. No se corrigió (fuera de alcance de esta tarea): pendiente para Luciano. Opciones a evaluar: no iniciar el fetch hasta confirmar que el decodificador soporta el códec/`configure`, reutilizar la respuesta del `<video>`, o añadir `Cache-Control` al video.

### Fase 2 (contenido sintético publicado)

| Página | Perfil | Performance | A11y / BP / SEO | LCP | CLS | TBT | JS transferido (B) | Total transferido (B) | Peticiones |
|---|---|---|---|---|---|---|---|---|---|
| `/` | Móvil | 100 | 96 / 96 / 100 | 1,06 s (1,055-1,056) | 0,0217 | 0 ms | 351 888 | 2 852 303 (5 181 132 en 1 de 3) | 23 |
| `/` | Escritorio | 100 | 96 / 96 / 100 | 0,29 s (0,286-0,287) | 0,0095 | 0 ms | 351 888 | 5 181 132 (2 852 303 en 1 de 3) | 23 |
| `/en` | Móvil | 100 | 96 / 96 / 100 | 1,06 s (1,055-1,056) | 0,0317 | 0 ms (3 ms en 1 de 3) | 351 888 | 2 852 108 (5 180 937 en 1 de 3) | 23 |
| `/en` | Escritorio | 100 | 96 / 96 / 100 | 0,29 s (0,285-0,286) | 0,0154 | 0 ms | 351 888 | 5 180 937 (2 852 108 en 1 de 3) | 23 |

- Con contenido se añaden 3 peticiones y unos 19 KB (API y foto sintética, mucho más ligera que contenido real). El LCP baja, probablemente porque el elemento LCP deja de ser el poster de la escena (no se verificó el elemento exacto). El CLS sube (0,0095 a 0,0317) por el contenido que llega de la API, pero queda lejos del umbral de 0,1. No se persiguió.
- El contenido sintético no representa el peso del contenido real (fotos, imágenes de proyectos); esta fase mide la ruta de código con datos, no el peso final.

### Métricas de fotogramas y scroll

Suite de movimiento (referencia, `docs/testing/V1_QA_MATRIX.md`): 4x CPU, 30 pasos de rueda, p50 16,7 ms, p95 16,8-33,4 ms, 0-1 long task (máx. 50 ms); 6x, p95 33,4 ms, 0 long tasks.

Tras F3 (A-2, bucle `requestAnimationFrame` bajo demanda): con la escena asentada, fuera del viewport o con `document.hidden` simulado el hook programa 0 callbacks/s en los cinco proyectos (antes ~61/s Chromium, 88-100/s Firefox, 3-6/s WebKit). Durante el scroll el comportamiento es el mismo: 3 corridas de la suite de CPU en Chromium (Windows, local) dieron a 4x p50 16,7 ms, p95 16,7-16,8 ms, 0 long tasks, y a 6x p50 16,7 ms, p95 16,8-33,3 ms, 0 long tasks (una corrida intermedia previa con 1 long task de 63 ms a 6x no se repitió en las tres siguientes).

Medición adicional sobre la runtime real con contenido (fase 2), Chromium 1280x800 con `--enable-precise-memory-info`, `/en`, 60 pasos de rueda (recorrido de 6 647 px, unos 4,9 s), intervalos de `requestAnimationFrame`:

| Throttle CPU | Fotogramas | p50 | p95 | p99 | Máx | > 33 ms | Long tasks (nº / máx) | Heap JS antes a después | Recursos (nº / bytes transferidos) |
|---|---|---|---|---|---|---|---|---|---|
| 1x | 295 | 16,7 ms | 16,7 ms | 16,8 ms | 16,8 ms | 0 | 0 / 0 ms | 9,9 a 6,5 MB | 21 / 5 153 521 |
| 4x | 292 | 16,7 ms | 16,8 ms | 16,8 ms | 16,8 ms | 0 | 0 / 0 ms | 5,3 a 6,4 MB | 21 / 5 153 521 |

El heap no es concluyente (el recolector de basura se ejecuta entre medidas; en 1x incluso baja): no se observa crecimiento sostenido, pero una sola muestra no prueba ausencia de fugas. La suma de recursos de `getEntriesByType('resource')` incluye los dos pedidos del MP4 (2 328 548 B cada uno en esa vista).
Al momento de esta medición, el 404 de consola era `/runtime-config.json` (analítica apagada). Desde P-1 (F4) ese pedido responde `200` con `{}` y la consola queda sin errores.

### Build y tamaño de imágenes

| Elemento | v0.9.2 | v1.0.0 (candidata) | Delta |
|---|---|---|---|
| `assets/main-*.js` | 350 563 B | 349 989 B | -574 B |
| `assets/main-*.css` | 22 011 B | 22 011 B | 0 |
| Fuentes (14 archivos) | 313 988 B | 313 988 B | 0 |
| Video V4 `.mp4` | 2 328 248 B | 2 328 248 B | 0 |
| Poster V4 `.webp` | 14 012 B | 14 012 B | 0 |
| JPEG social (`social/luciano-gonzalez-social.jpg`) | no existía | 89 777 B | +89 777 B |
| `theme-init.js` / `noscript.css` | no existían | 652 B / 466 B | +1 118 B |
| `/srv/www` completo (`du -sb`) | 3 139 164 B | 3 233 173 B | +94 009 B (+3 %) |

El incremento del directorio publicado se debe a activos nuevos (JPEG social, `theme-init.js`, `noscript.css`); el JPEG social y `noscript.css` no se descargan en una visita normal de la SPA (solo los consumen rastreadores/vistas previas y el modo sin JS). La imagen web contiene únicamente `dist` (`/srv/www`: `404.html`, iconos, `assets`, `en`, `media`, `noscript.css`, `robots.txt`, `sitemap.xml`, `social`, `theme-init.js`): oxlint y Playwright no entran en el bundle. Las cabeceras CSP y de seguridad añaden unos cientos de bytes por respuesta, sin efecto medible en LCP/TBT.

Imágenes locales (tamaño de `docker image ls`, v0.9.2 identificadas por la etiqueta OCI `org.opencontainers.image.version`):

| Imagen | v0.9.2 | v1.0.0 (construida local) |
|---|---|---|
| web | 94,6 MB (26,8 MB contenido) | 98 MB (27,7 MB) |
| gateway | 88,5 MB (24 MB) | 91,7 MB (24,8 MB) |
| api | 1,04 GB (235 MB) | 1,06 GB (237 MB) |

### Interpretación

- No hay regresión superior al 10 % en LCP, TBT ni JS transferido entre la fase 1 y la línea base. Las diferencias son ruido (LCP +4 %) o activos nuevos esperados (B6: `theme-init.js`).
- El único hallazgo relevante de rendimiento es la doble descarga del MP4 (2,33 MB), anterior a este hito (ya estaba en v0.9.2) y no corregida en esa medición (resuelta después por A-1: banco de frames desactivado y `Cache-Control` en `/media/*`, 2026-12-13).
- Las puntuaciones se informan, no se persiguen: los valores sintéticos de Lighthouse no deben usarse como objetivo.

### Limitaciones

Docker Desktop sobre Windows, sin red real (localhost, sin latencia ni pérdida; Lighthouse móvil aplica throttling simulado), una sola máquina, Chrome 158 headless, contenido sintético no representativo del peso real, tres ejecuciones por combinación (variación mínima observada en métricas, pero no se estiman intervalos estadísticos), mediciones de heap de una sola muestra, y sin dispositivo móvil real.
