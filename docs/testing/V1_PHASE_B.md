# v1.0.0 Fase B (seguridad): verificación

Fecha: 2026-12-08. Rama `feat/v1.0.0-release-readiness`, HEAD verificado `9f6afa1`. Esta página registra evidencia de comandos reales; no modifica código de aplicación ni de infraestructura. El stack de verificación usó únicamente datos sintéticos (`infra/validation/seed-synthetic.sh`) y credenciales desechables fuera del repositorio. No se contactó producción ni se usó el puerto 8000.

## Comprobaciones automáticas

| # | Comprobación | Comando | Resultado |
| --- | --- | --- | --- |
| 1 | Frontend | `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test:run`, `pnpm build`, `pnpm verify:build -- --require-social` | PASS: 25 archivos, 111 tests; build y verify-build exit 0 |
| 2 | Validador del repositorio | `node infra/validation/validate-repository.mjs` | PASS ("Repository and environment contract pass") |
| 2 | Entrypoint web (host) | `bash infra/validation/test-web-entrypoint.sh` | PASS: 30 pasaron, 0 fallaron |
| 3 | Auditoría Composer | `composer audit --locked` | PASS: 0 advisorías |
| 3 | Auditoría pnpm | `pnpm audit` | PASS: 0 vulnerabilidades |
| 3 | Gitleaks historial completo | imagen `zricethezav/gitleaks:v8.30.1`, `git --log-opts=--all --redact --exit-code 1` sobre el repositorio principal | PASS: 267 commits escaneados, 0 filtraciones |
| 4 | Compose producción | `docker compose --env-file <desechable> -f compose.production.yaml config --quiet` | PASS |
| 4 | Compose desarrollo | `docker compose -f compose.yaml config --quiet` | PASS |
| 4 | Caddy | `caddy validate` (caddy:2.11.9-alpine) de `infra/caddy/Caddyfile.production`, `infra/caddy/Caddyfile`, `infra/docker/web/Caddyfile` | PASS (los tres, exit 0) |
| 4 | actionlint | `rhysd/actionlint:1.7.12` sobre `.github/workflows` | PASS (exit 0, sin hallazgos) |
| 5 | Backend completo | `COMPOSE_PROJECT_NAME=portfolio-v1-test docker compose --profile test run --rm api-test php artisan test` | PASS: 729 tests, 4226 aserciones, 812 s. Requirió `composer install` previo en el volumen `api_vendor` desechable. Stack retirado con `down --volumes --remove-orphans`; árbol limpio |
| 6 | Build de producción con los Dockerfile reales | `docker compose --env-file <f> -f compose.production.yaml -p portfolio-v1-phase-b up -d --build --wait` | PASS: los 4 servicios healthy; el build usó `node:24.23.0-bookworm-slim`, `caddy:2.11.9-alpine` y php 8.5.13 |
| 6 | Migraciones | `exec -T -u www-data api php artisan migrate --force` | PASS |
| 6 | Fixture sintético | `bash infra/validation/seed-synthetic.sh portfolio-v1-phase-b` | PASS (1 proyecto, 1 tecnología, 1 experiencia, 1 caso, 2 CV, foto de perfil) |
| 6 | Smoke de producción | `bash infra/validation/smoke-production.sh http://127.0.0.1:28000` | PASS: 155 pasaron, 0 fallaron |

### Versiones verificadas dentro de las imágenes

| Componente | Versión observada |
| --- | --- |
| PHP (api) | 8.5.13 |
| Caddy (gateway) | 2.11.9 |
| Caddy (web) | 2.11.9 |
| MySQL | 8.4.13 |
| Node (etapa de build web) | 24.23.0 (verificado por la línea `FROM` y el log de build; la imagen final es Caddy y no contiene `node`) |

### Advisorías antes y después

| Gestor | Antes | Después |
| --- | --- | --- |
| Composer | 69 advisorías en 18 paquetes | 0 |
| pnpm | 10 | 0 |

## Cabeceras de seguridad (stack en ejecución, `http://127.0.0.1:28000`)

Todas las cabeceras aparecen exactamente una vez. No hay HSTS (lo gestiona el Caddy global de operaciones). Todas las respuestas llevan `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` (cámara, micrófono, geolocalización, etc. denegados), `Referrer-Policy: strict-origin-when-cross-origin`, `X-Content-Type-Options: nosniff` y `X-Frame-Options: DENY`; la tabla muestra lo que difiere.

| Ruta | Estado | CSP | Otras cabeceras relevantes |
| --- | --- | --- | --- |
| `/` | 200 | `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:; font-src 'self'; media-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'` | `Cache-Control: no-cache`; `Server: Caddy` |
| `/en` | 200 | igual que `/` | igual que `/` |
| `/api/v1` | 200 | ninguna | `X-Robots-Tag: noindex, nofollow`; `Cache-Control: no-cache, private`; `X-Ratelimit-Limit: 60`; `Server: Apache/2.4.71 (Debian)` |
| `/admin/login` | 200 | `frame-ancestors 'none'; object-src 'none'; base-uri 'self'` | `Cache-Control: ... no-store, private`; `X-Robots-Tag: noindex, nofollow`; `Server: Apache/2.4.71 (Debian)` |
| `/cv/luciano-gonzalez-es.pdf` | 200 | ninguna | `Content-Type: application/pdf`; `Content-Disposition: attachment`; `Cache-Control: no-store, private`; `X-Ratelimit-Limit: 30` |
| ruta inexistente | 404 | igual que `/` | `X-Robots-Tag: noindex, nofollow`; `Server: Caddy` |
| `/es` | 308 | ninguna | `Location: /` |
| `/runtime-config.json` | 404 (analítica OFF) al momento de esta fase; desde P-1 (F4): 200 con cuerpo `{}` | ninguna | `Cache-Control: no-store`; `X-Robots-Tag: noindex, nofollow` |

Confirmado: la CSP de los documentos frontend no contiene `unsafe-inline` ni `unsafe-eval`, y con la analítica desactivada no admite ningún origen de terceros. La CSP de administración solo declara `frame-ancestors`, `object-src` y `base-uri`.

## Administración en navegador real (Playwright)

Stack: `http://127.0.0.1:28000` (HTTP, `SESSION_SECURE_COOKIE` con su valor por defecto `true`). Usuario administrador desechable, sin credenciales en este documento. Imagen PNG de 64x64 válida, PDF mínimo válido, y un archivo `.php` renombrado `.png`.

| Comprobación | Chromium | Firefox |
| --- | --- | --- |
| `GET /admin` sin sesión | redirige a `/admin/login` | redirige a `/admin/login` |
| Login inválido | mensaje genérico "These credentials do not match our records." | igual |
| Login válido | llega a `/admin` | llega a `/admin` |
| Cookie de sesión | `laravel-session`: Secure=true, HttpOnly=true, SameSite=Lax | igual |
| Cookie `XSRF-TOKEN` | Secure=true, HttpOnly=false (por diseño de Laravel), SameSite=Lax | igual |
| Perfil: subir foto PNG y guardar | `upload-file` POST 200; "Saved" | POST 200; "Saved" |
| Perfil: subir `.php` renombrado `.png` | POST 422: "The photo field must be a file of type: image/jpeg, image/png, image/webp, application/pdf."; el guardado posterior no lo incluye | igual (422) |
| Proyecto sintético: captura de galería PNG y guardar | POST 200; "Saved" | POST 200; "Saved" |
| Tecnologías: icono PNG y guardar | POST 200; "Saved" | POST 200; "Saved" |
| Documentos CV: PDF y guardar | POST 200; "Saved" | POST 200; "Saved" |
| Consola / CSP | solo el 422 esperado del archivo rechazado; sin violaciones CSP | solo avisos "Empty string passed to getElementById()" de `select.js` de Filament; sin violaciones CSP |
| Cerrar sesión; `/admin` después | redirige a `/admin/login` | igual |

Las reglas nuevas de subida temporal de Livewire (`required|file|max:8192|mimetypes:image/jpeg,image/png,image/webp,application/pdf`) no rechazan archivos legítimos y sí rechazan el contenido PHP. Tras las pruebas, `grep -rl "<?php" storage/app` dentro del contenedor devuelve 0 archivos. Las cookies con `Secure` funcionaron sobre `http://127.0.0.1` porque los navegadores tratan loopback como contexto seguro; esto no demuestra el comportamiento bajo HTTP en otro host.

## Limitaciones abiertas

- Corregido tras la revisión independiente: el api oculta su identidad (`ServerTokens Prod`, `ServerSignature Off`, `TraceEnable Off` en `apache-vhost.conf`) y el gateway elimina la cabecera `Server` (`-Server`). `smoke-production.sh` comprueba que las páginas de error generadas por Apache (TRACE, `/storage/`) y las cabeceras de `/api/v1`, `/admin/login` y el CV no contienen `Apache` ni `Debian`.
- El pipeline de CI y la imagen real publicada en GHCR no se ejecutaron aquí; esta verificación es local.
- No se probó HSTS ni el comportamiento TLS: pertenecen al Caddy global y Cloudflare de operaciones.
- Un contenedor de pruebas necesita `composer install` previo en un volumen `api_vendor` vacío.
- Las comprobaciones manuales de abajo quedan pendientes de Luciano. La política de confidencialidad cambió el 2026-12-09: nombrar empleadores, proveedores, referencias y contacto es decisión suya, y la firma de los CV públicos es ahora su decisión al cargarlos manualmente (`docs/security/CONFIDENTIALITY_REVIEW.md`). Quedan por revisar los metadatos del PDF.

## Revisión manual de Luciano

Stack local activo: `http://127.0.0.1:28000`. Marcar Veredicto y Notas tras revisar manualmente.

| Comprobación | Veredicto | Notas |
| --- | --- | --- |
| Login de administración válido |  |  |
| Cerrar sesión |  |  |
| Login inválido (mensaje genérico) |  |  |
| `/admin` directo sin sesión redirige al login |  |  |
| Descarga del CV (es y en) |  |  |
| Sitio público en escritorio |  |  |
| Sitio público en móvil |  |  |
| Subir y reemplazar la foto de perfil |  |  |
| Subir y reemplazar una imagen de proyecto |  |  |
| Cabeceras de respuesta en devtools (CSP, nosniff, sin HSTS) |  |  |
| Confidencialidad de los CV públicos revisada según `docs/security/CONFIDENTIALITY_REVIEW.md` |  |  |

### Veredicto de Luciano (2026-12-09)

Reporte textual de Luciano sobre el gate de Phase B: **"1 Aprobado"** (prueba manual del stack local: login y logout del admin, login inválido, `/admin` sin sesión, descarga de CV, sitio público, subidas y cabeceras). Los puntos del checklist se aprobaron en conjunto, no fila por fila, por lo que la tabla anterior no se completó fila por fila.

Sobre confidencialidad, Luciano decidió abrir la política (se pueden nombrar empresas con las que trabajó y agregar referencias; la carga de los CV de producción es manual y la decisión final es suya). La documentación se actualizó en `docs/content/CONFIDENTIALITY_MATRIX.md`, `docs/PROJECT.md`, `docs/security/CONFIDENTIALITY_REVIEW.md` y `docs/security/SECURITY_CHECKLIST.md`.

El push de la rama y el PR en borrador **no** fueron autorizados todavía; se vuelve a pedir cuando haga falta (Phase C).

El stack `portfolio-v1-phase-b` se eliminó después de la aprobación.
