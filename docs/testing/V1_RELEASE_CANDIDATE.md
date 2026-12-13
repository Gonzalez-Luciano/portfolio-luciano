# V1 — Verificación limpia del release candidate

Registro de la verificación completa de `v1.0.0` (tarea F2) hecha desde un **clon nuevo** de la rama `feat/v1.0.0-release-readiness` en el HEAD `f5dd395`, en un directorio temporal fuera del worktree de desarrollo. Todo corrió en local sobre proyectos Compose descartables; no se tocó producción, el VPS, Cloudflare, DNS ni Search Console, y no se hizo ninguna petición al dominio real.

## Entorno

| Elemento | Versión / valor |
| --- | --- |
| Sistema | Windows 11 Pro (Git Bash), Docker 29.10.1, Docker Compose 5.8.1 |
| Node / pnpm | Node 24.14.1 local (CI fija 24.23.0); pnpm 11.20.0 (el de `packageManager`) |
| Runtime de producción (imagen api) | PHP 8.5.13, Laravel 13.46.0 |
| Playwright | 1.65.2 (chromium, firefox, webkit) |
| Clon | `git clone --branch feat/v1.0.0-release-readiness`, HEAD `f5dd395`, árbol limpio antes y después de las pruebas |
| Imágenes locales (build desde el clon) | api `sha256:6c1366740930`, web `sha256:06505d11810a`, gateway `sha256:3c0b17ea8028` (tags `portfolio-*:local`; no son los digests de GHCR, que se registran tras publicar) |

## Resultados

| Verificación | Comando | Resultado | Cifras |
| --- | --- | --- | --- |
| Contrato del repositorio | `node infra/validation/validate-repository.mjs` | PASS (exit 0) | "Repository and environment contract pass." |
| Entrypoint web | `bash infra/validation/test-web-entrypoint.sh` | PASS | 30 comprobaciones, 0 fallos |
| Instalación web | `pnpm install --frozen-lockfile` | PASS | lockfile respetado |
| Lint | `pnpm lint` (oxlint `--deny-warnings`) | PASS | 0 avisos |
| Formato web | no configurado (solo oxlint) | n/a | n/a |
| Type check | `pnpm typecheck` | PASS | app y e2e sin errores |
| Unitarias | `pnpm test:run` | PASS | 29 archivos, 155 pruebas |
| Build | `pnpm build` | PASS | exit 0 |
| Contrato del build | `pnpm verify:build -- --require-social` | PASS | exit 0 |
| Auditoría web | `pnpm audit --audit-level high` | PASS | sin vulnerabilidades conocidas |
| Composer install | `docker compose --profile test run --rm api-test composer install` (proyecto `portfolio-v1-test-rc`) | PASS | desde `composer.lock` |
| Pint | `vendor/bin/pint --test` | PASS | 269 archivos |
| Larastan | `vendor/bin/phpstan analyse` (nivel 1) | PASS | `[OK] No errors` |
| Suite backend | `php artisan test` (MySQL descartable) | PASS | 751 pruebas, 5018 aserciones, 780 s |
| Auditoría Composer | `composer audit --locked` (composer:2.10.2) | PASS | sin advisories |
| gitleaks (historial) | `zricethezav/gitleaks:v8.30.1 git` | PASS | 318 commits, sin filtraciones |
| gitleaks (árbol) | `zricethezav/gitleaks:v8.30.1 dir` | PASS | sin filtraciones |
| Compose de producción y de desarrollo | `docker compose -f compose.production.yaml config --quiet` y `-f compose.yaml` | PASS | ambos exit 0 |
| Build de imágenes de producción | `docker compose -p portfolio-v1-rc -f compose.production.yaml build` | PASS | gateway, web y api |
| Arranque del runtime | `up -d --wait` + `migrate --force` + `seed-synthetic.sh` | PASS | 4 servicios healthy; contenido sintético publicado |
| Humo del runtime | `bash infra/validation/smoke-production.sh http://127.0.0.1:28800` | PASS | 181 aprobadas, 0 fallos (analítica apagada) |
| E2E de runtime + a11y de runtime | `bash infra/validation/e2e-runtime.sh` (proyecto `portfolio-v1-e2e`, puerto 28300) | PASS | 108 pruebas, 0 fallos, en chromium, firefox, webkit y mobile-chromium (incluye `a11y-runtime`) |
| Backup / restore | `bash infra/validation/backup-restore-test.sh` | PASS | 55 aprobadas, 0 fallos, 175 s |
| Pila de prueba, e2e y backup limpiadas | `down -v` por proyecto | PASS | 0 contenedores, volúmenes y redes sobrantes en `portfolio-v1-test-rc`, `portfolio-v1-e2e`, `portfolio-v1-bkp-a` y `portfolio-v1-bkp-b` |

### Incidente de la verificación (no es un defecto del repositorio)

La primera corrida de `e2e-runtime.sh` dio 5 fallos (4 en la prueba de CORS y 1 en la subida de galería de Firefox). La causa fue del operador: en la misma sesión de shell estaban exportadas las variables del perfil de pruebas del backend (`APP_URL=http://localhost:8000`, etc.), que tienen prioridad sobre el `--env-file` del script, así que la API emitió `http://localhost:8000` como origen CORS en lugar del puerto 28300. Se repitió con el entorno limpio: 108 de 108. El registro de la corrida contaminada no se usa como evidencia. Lección operativa: ejecutar los scripts de `infra/validation/` sin variables `APP_URL`/`MYSQL_*` exportadas.

## Pila del release candidate (queda levantada)

| Dato | Valor |
| --- | --- |
| Proyecto Compose | `portfolio-v1-rc` |
| URL | `http://127.0.0.1:28800` (solo loopback) |
| Contenido | sintético (`seed-synthetic.sh`), con foto, imagen, CV de prueba |
| Administración | `http://127.0.0.1:28800/admin/login`, correo `admin@example.test`; administrador descartable |
| Archivo de la contraseña | `%TEMP%\rc-secrets\admin-password` (solo la ruta; el contenido no se imprime ni se registra) |
| Archivo de entorno | `%TEMP%\rc-secrets\rc.env` (fuera del repositorio) |
| Derribo | `docker compose -p portfolio-v1-rc --env-file <rc.env> -f compose.production.yaml down -v`, desde el clon en `%TEMP%\portfolio-v1-rc-clone` |
| Comprobación al final de F2 | 4 servicios `healthy`; `/` 200, `/es` 308, `/en` 200, `/admin/login` 200, `/api/v1/es/projects` 200 |

La cookie de sesión conserva el valor por defecto de producción (`SESSION_SECURE_COOKIE=true`): los navegadores aceptan cookies `Secure` sobre `http://127.0.0.1`, y el E2E de administración inicia sesión así en Chromium y Firefox; solo un host HTTP que no sea loopback requeriría `false`.

## CI de GitHub

Ejecución `48877409340` (evento `pull_request`, PR 3 en borrador) sobre el HEAD `f5dd395`: **success** en los seis trabajos: Repository contract, Frontend, Backend, Runtime end-to-end, Production runtime y Security scan.

## Lo que esta verificación NO cubre

- Un escaneo de vulnerabilidades a nivel de sistema operativo de las imágenes base: no se ejecutó; el criterio se cumplió a nivel de parche upstream de PHP, Caddy, MySQL y Node.
- Los ítems manuales de `V1_QA_MATRIX.md`: lector de pantalla, zoom, teclado real, touch/touchpad/rotación reales.
- Safari e iPhone reales, Chrome Android y Firefox reales (WebKit de Playwright no es Safari).
- Revisión visual y de contenido del RC por Luciano (checklist de la puerta F4).
- Google Search Console, indexación real, validadores de tarjetas sociales externos y analítica Umami real (la analítica quedó apagada).
- Producción, VPS, Cloudflare, DNS, Caddy global y HSTS en el borde; no se ejecutó nada contra ellos.
- Digests de GHCR y el workflow de publicación: no existían al momento de esta verificación; ver la sección "Publicación" al final.
- La revisión independiente final (F3) y la aprobación final de Luciano. **Luciano todavía no dio la aprobación manual final de la release candidate** (el 2026-12-13 decidió sobre la deuda registrada: ver `V1_ERROR_REPORT.md` sección 6).

## Publicación

`v1.0.0` se publicó después de esta verificación (2026-12-13), sin cambios de código posteriores al RC en este registro.

- Commit de merge en `main`: `fa32b30e290404062f0917a26710f1f8785334af` (tag anotado `v1.0.0`).
- GitHub Release: https://github.com/Gonzalez-Luciano/portfolio-luciano/releases/tag/v1.0.0
- Workflow de release: run `49139260579`, success. CI sobre `main`: run `49138490304`, success.
- Imágenes en GHCR (tags `v1.0.0`, `sha-<commit>`, `latest`; `v1.0.0` y `sha-<commit>` con el mismo digest): los digests están en `docs/DEPLOYMENT.md`.
- Verificación de las imágenes publicadas: etiquetas OCI `version` y `revision` correctas; instaladas por digest en un proyecto local aislado con smoke 181/181 (analítica apagada).
- No se ejecutó nada contra el VPS ni producción: **deployment NO ejecutado**.
