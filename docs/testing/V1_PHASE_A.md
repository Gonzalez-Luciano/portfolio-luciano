# v1.0.0 — Verificación de runtime de la Fase A

Fecha: 2026-12-08 · Rama: `feat/v1.0.0-release-readiness` · Base: `870e3cc`

## Método

- Stack de producción local (`compose.production.yaml`), proyecto `portfolio-v1-phase-a`, construido desde el árbol de trabajo, expuesto solo en `127.0.0.1:28000` (no se usó el puerto 8000 ni ningún dominio real).
- Archivo de entorno descartable fuera del repositorio, con `APP_KEY` y contraseñas aleatorias (no se registran aquí).
- Migraciones: `php artisan migrate --force` (OK).
- Smoke: `bash infra/validation/smoke-production.sh http://127.0.0.1:28000`.
- Verificaciones SEO con `curl` sobre el HTML servido.
- El stack queda en ejecución para la revisión manual.

## Resultados

| Chequeo | Resultado |
| --- | --- |
| Build + `up --wait` (4 servicios healthy) | PASS |
| Migraciones | PASS |
| Smoke de producción: 57 PASS / 0 FAIL | PASS |

### Metadatos por ruta

| Chequeo | `/` | `/en` |
| --- | --- | --- |
| `<title>` "Luciano González — Backend Engineer \| PHP & Laravel" | PASS | PASS |
| meta description (es / en respectivamente) | PASS | PASS |
| canonical (`https://lucianogonzalez.dev/` y `/en`) | PASS | PASS |
| hreflang es, en, x-default (3) | PASS | PASS |
| og:type, site_name, title, description, url, locale (+alternate) | PASS | PASS |
| og:image, og:image:width=1200, og:image:height=630, og:image:alt | PASS | PASS |
| twitter:card, title, description, image, image:alt | PASS | PASS |
| JSON-LD Person + WebSite | PASS | PASS |

Nota: las URLs absolutas (canonical, og:url, og:image) apuntan a `https://lucianogonzalez.dev` por diseño del shell, no a `APP_URL` local.

### Rutas y recursos

| Chequeo | Resultado |
| --- | --- |
| `/es` responde 308 con `Location: /` | PASS |
| `/sitemap.xml` 200, 2 URLs con hreflang | PASS |
| `/robots.txt` 200, `Allow: /` + Sitemap | PASS |
| Ruta inexistente: 404 + `X-Robots-Tag: noindex, nofollow` | PASS |
| `/admin`: 302 a login + `X-Robots-Tag: noindex, nofollow` | PASS |
| `/social/luciano-gonzalez-social.jpg`: 200 `image/jpeg` | PASS |
| Cadena obsoleta `ink-tree-network-v3`: 0 apariciones (HTML `/`, `/en` y archivos js/html/css de la imagen web) | PASS |

### Hash de la imagen social

SHA-256 servida = SHA-256 de `web/public/social/luciano-gonzalez-social.jpg`:

`ab7b94afb8fc14f6793468041547627ccd46c682cd969da967462ccf9bab0d4c` — PASS

## Revisión manual de Luciano

Stack local: `http://127.0.0.1:28000` (dejado en ejecución).

| Revisión | Veredicto |
| --- | --- |
| Imagen social: rostro sin deformar | |
| Imagen social: texto exacto | |
| Imagen social: recorte aceptable | |
| Escritorio (devtools): `/` | |
| Escritorio (devtools): `/es` (redirige a `/`) | |
| Escritorio (devtools): `/en` | |
| Móvil (devtools): `/` | |
| Móvil (devtools): `/en` | |
| Ctrl+U en `/`: etiquetas sociales (og/twitter) correctas | |
| Ctrl+U en `/en`: etiquetas sociales (og/twitter) correctas | |

### Veredicto de Luciano (2026-12-08)

Reporte textual de Luciano sobre los cuatro puntos del checklist entregado (1. imagen social; 2. `/`, `/es`, `/en` en escritorio y móvil; 3. código fuente con etiquetas og/twitter; 4. página sin JavaScript): **"1. Aprobado 2. Aprobado 3. Aprobado 4. Aprobado"**.

Los cuatro puntos agrupan las filas de la tabla anterior; no se completaron fila por fila porque el veredicto se recibió por punto, no por fila. El stack `portfolio-v1-phase-a` se eliminó después de la aprobación.
