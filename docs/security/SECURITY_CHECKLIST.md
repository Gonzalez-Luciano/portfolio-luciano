# Checklist de seguridad — Fase 9 (v1.0.0)

Rama auditada: `feat/v1.0.0-release-readiness`. Este documento mapea cada ítem de la Fase 9 de `ROADMAP.md` con la evidencia que existe en la rama. No marca la fase como cerrada: el cierre de los ítems `Pendiente...` depende de Luciano u operaciones.

Estados: `Cubierto (evidencia)`, `Cubierto por decisión de política de Luciano`, `Parcial (qué falta)`, `Pendiente de evidencia manual de Luciano`, `Fuera del repositorio (operaciones)`.

## Matriz ítem por ítem

| # | Ítem de Fase 9 | Evidencia en la rama | Estado |
|---|---|---|---|
| 1 | Revisar autenticación del panel | `User::canAccessPanel` exige `is_admin`; `api/tests/Feature/Admin/PanelAccessTest.php` (invitado redirigido, no administrador 403); `AdminAccessHardeningTest` (logout invalida la sesión, intentos de login fallidos limitados); cookie de sesión `Secure` en producción (`ef4a280`, `SessionCookieConfigurationTest`) | Cubierto (evidencia) |
| 2 | Desactivar registro público | `AdminAccessHardeningTest::test_public_registration_is_not_available` y `test_password_reset_is_not_available` (404); el panel solo declara `->login()` | Cubierto (evidencia) |
| 3 | Rate limiting | `public-api` 300/min y `cv-download` 30/min por IP (`api/app/Providers/AppServiceProvider.php`). Prueban el 429: `ApiVersionTest::test_public_api_limiter_returns_the_rate_limited_error_contract` y `CvDownloadTest::test_the_cv_download_limiter_throttles_after_thirty_requests_per_minute`; login de Filament: `AdminAccessHardeningTest::test_repeated_failed_logins_are_throttled` | Cubierto (evidencia) |
| 4 | CORS por dominio | `api/config/cors.php`: `paths=api/*`, solo `GET`, origen único `APP_URL`, sin credenciales. `api/tests/Feature/Api/V1/PublicApiCorsTest.php` (Fase C, C9): preflight desde el origen permitido, origen ajeno nunca reflejado ni `*`, preflight POST no permitido, sin `Access-Control-Allow-Credentials` | Cubierto (evidencia) |
| 5 | Validación de archivos | Detección de MIME por contenido, extensión derivada del MIME, nombre generado por UUID: `docs/security/FILE_SECURITY.md`; `api/tests/Feature/Assets/UploadSecurityTest.php`; `8631fb6`, `a05c2f3` (subidas temporales de Livewire limitadas a tipos permitidos) | Cubierto (evidencia); riesgos residuales abajo |
| 6 | Límites de tamaño | `UploadSecurityTest` (máximo exacto aceptado, +1 byte rechazado, archivo vacío rechazado), límite de subida temporal de Livewire (`a05c2f3`), `FILE_SECURITY.md` §2 | Cubierto (evidencia) |
| 7 | Sanitización | Validación de servidor en dominio/Filament, salida JSON por API Resources, el front no usa `innerHTML` ni `dangerouslySetInnerHTML` (`grep` en `web/src`: sin resultados), nombres de archivo nunca provienen del cliente. No hay una suite dedicada de XSS/HTML | Sin test específico de sanitización de HTML; el contenido lo edita solo el administrador). **Aceptada como deuda posterior a v1.0.0 por Luciano (2026-12-13)**; la prueba no existe. | Cubierto por decisión de Luciano (deuda aceptada, 2026-12-13) |
| 8 | Cabeceras de seguridad | Gateway: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`, CSP base (`8e4d11f`, `infra/caddy/Caddyfile.production`); CSP de documentos del front en el runtime web (`f6bcc1e`; `1007ba8` y `002de0b` endurecen el origen de analítica que la alimenta; `infra/validation/test-web-entrypoint.sh` en CI). HSTS lo emite el borde | Parcial (HSTS fuera del repositorio; el admin no tiene CSP completa, ver riesgos) |
| 9 | Gestión de secretos | Solo `.env.example`/`.env.production.example` rastreados (job `repository` de CI), gitleaks sobre el historial completo en CI (`73e3528`), imágenes sin `.env`/claves (job `production-runtime`), `docs/security/SECRETS_POLICY.md` | Cubierto (evidencia) |
| 10 | Rotación de credenciales iniciales | Comando `portfolio:reset-admin-password` (`42ee321`) con tests (`d60c92b`, `ResetAdminPasswordTest`). La rotación real de la credencial inicial en el entorno publicado no se ejecuta desde este repositorio | Pendiente de evidencia manual de Luciano |
| 11 | Procedimiento de backup (MySQL + ambos volúmenes) | `infra/backup/backup.sh`, `restore.sh` (`5f68c40`, `3efa435`); `docs/testing/V1_BACKUP_RESTORE.md` y `docs/DEPLOYMENT.md`. Backups reales, cifrado, retención y copia externa: operaciones | Cubierto (evidencia) a nivel de aplicación; el backup real del VPS es Fuera del repositorio (operaciones) |
| 12 | Restauración de prueba en entorno local descartable | `bash infra/validation/backup-restore-test.sh`: 54 PASS / 0 FAIL (2026-12-08, `V1_BACKUP_RESTORE.md`); 55 PASS / 0 FAIL en la verificación de la release candidate (`V1_RELEASE_CANDIDATE.md`) | Cubierto (evidencia) |
| 13 | Actualización de dependencias | Composer: 69 advisorías en 18 paquetes a 0 (`6fbedc0`, `8fa1cf7`); pnpm: 10 advisorías a 0 (`8a15d39`); PHP, Caddy, MySQL y Node a parches vigentes (`600889e`) | Cubierto (evidencia) |
| 14 | Auditoría de paquetes | Job `security` de CI: `composer audit --locked` y `pnpm audit --audit-level high` (`73e3528`); resultado local: 0 en ambos | Cubierto (evidencia) |
| 15 | Revisión de logs | `ProductionErrorSanitizationTest`: `dontFlash` es efectivo (una validación fallida no guarda `password`, `password_confirmation` ni `current_password` en el input antiguo de la sesión; falsable: se verificó con una mutación); un registro de excepción reportada no contiene el valor enviado en `password` (Laravel no incluye el input de la petición en el contexto; test de bloqueo, falla si se añade); un login fallido de Filament es rechazado y no escribe la contraseña en los logs capturados. El log de servidor conserva el mensaje original de la excepción por diseño. Revisión de retención/rotación/acceso a logs: operaciones | Parcial (política de retención/acceso fuera del repositorio) |
| 16 | Ocultar información interna en errores | `ProductionErrorSanitizationTest` (500 web y API, error de BD, 404; sin clase, ruta, SQL, secreto ni trazas) y `SafeFailureMessageTest` / `04384a6` (notificaciones del admin). Páginas de error generadas por Apache y cabecera `Server`: `ServerTokens Prod`, `ServerSignature Off`, `TraceEnable Off` (`apache-vhost.conf`) y `-Server` en el gateway, verificados por la sección "server identity" de `smoke-production.sh` (7661e53; `smoke-production.sh` 161 PASS) | Cubierto (evidencia) |
| 17 | Política de contraseñas | `api/app/Support/AdminPasswordPolicy.php` (mínimo 12 caracteres, distinta del correo, sin reglas de composición); `AdminPasswordPolicyTest`; `42ee321` | Cubierto (evidencia) |
| 18 | Protección de rutas administrativas | Autenticación y `canAccessPanel` en servidor (ítem 1), sin registro ni reset (ítem 2), login limitado (ítem 3). Cloudflare Access sobre `/admin` es defensa en profundidad opcional de operaciones | Cubierto (evidencia) en aplicación; Cloudflare Access es Fuera del repositorio (operaciones) |
| 19 | Revisión del CV público | `docs/security/CONFIDENTIALITY_REVIEW.md`: ambos CV nombran empleador, proveedores de pago, teléfono y correo | Pendiente de evidencia manual de Luciano |
| 20 | Revisión de información confidencial | `CONFIDENTIALITY_REVIEW.md` frente a `docs/content/CONFIDENTIALITY_MATRIX.md` y al contenido inicial; sección "Decisión de Luciano (2026-12-09)" y revisión de la matriz | Cubierto por decisión de política de Luciano (2026-12-09); la carga de los CV de producción es manual y decisión suya |

## Recuento de estados

| Estado | Ítems |
|---|---|
| Cubierto (evidencia) | 1, 2, 3, 4, 5, 6, 9, 11 (app), 12, 13, 14, 16, 17, 18 (app) = 14 |
| Parcial | 8, 15 = 2 (el resto de ambos es de operaciones) |
| Cubierto por decisión de Luciano | 7 (deuda aceptada, 2026-12-13), 20 (política, 2026-12-09) = 2 |
| Pendiente de evidencia manual de Luciano | 10, 19 = 2 |
| Fuera del repositorio (operaciones) | Componentes de 8 (HSTS), 11 (backup real), 15 (retención), 18 (Cloudflare Access): anotados dentro de las filas |

## Resumen de la evidencia por área

- **Errores en producción** (`ProductionErrorSanitizationTest`, 10 tests, de bloqueo: no se halló ninguna fuga que corregir): 500 web (contenido genérico `Server Error`) y en `/api/v1/...` (cuerpo por defecto de Laravel `{"message":"Server Error"}`; no hay manejador de 500 genérico con sobre `error.code`), `QueryException` con host/usuario, fallo real de conexión a la BD (se comprueba que se reportó una `QueryException` y que la respuesta no filtra nada), 404 web/API. Logs: `dontFlash` listado y efectivo en una redirección de validación, el log de una excepción reportada sin el valor de `password` y un login fallido de Filament sin contraseña en los logs capturados. Mutaciones comprobadas: quitar `password` de `dontFlash` hace fallar dos tests; añadir el input al contexto del log hace fallar uno.
- **Dependencias**: B1-B3 (ver ítem 13), job `security` de CI, escaneo de secretos con gitleaks en 248 commits y 0 hallazgos (B4).
- **Sesión, contraseñas, rotación**: B7, B8.
- **Subidas**: B10, `FILE_SECURITY.md`.
- **Backups**: B12, `V1_BACKUP_RESTORE.md`.

## Riesgos residuales

1. **Admin sin CSP completa.** Filament/Livewire/Alpine requieren `eval`; el admin solo recibe la CSP base del gateway (`frame-ancestors`, `object-src`, `base-uri`).
2. **Imágenes no re-codificadas.** Una imagen válida con un trailer (polyglot) se guarda como PNG generado inerte, pero el contenido de los bytes finales no se reescribe de forma general (`FILE_SECURITY.md`).
3. **PDF por magic bytes.** El CV se valida por tipo detectado y extensión; no se analiza el contenido interno del PDF.
4. **Topes del lock fuera de `composer.json`.** Guzzle 7, psr7 2 y brick/math 0.18 se conservan solo por `composer.lock`; un `composer update` sin precauciones puede subir a Guzzle 8 / brick-math 1.0 (`8fa1cf7`).
5. **Sin Dependabot/Renovate.** La actualización de dependencias es manual; el job `security` de CI solo detecta advisorías.
6. **HSTS en el borde.** Lo configura operaciones (Cloudflare/Caddy global), no este repositorio.
7. **Logs y retención.** El log de aplicación contiene el mensaje original de las excepciones (host/usuario de BD, rutas). Su acceso, rotación y retención son de operaciones.
8. ~~Sin test de CORS.~~ Cerrado por `PublicApiCorsTest` (Fase C, C9).
