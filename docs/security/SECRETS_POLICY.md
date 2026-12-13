# Política de secretos

Alcance: aplicación del portfolio. Ningún valor real aparece en este repositorio ni en este documento.

## 1. Dónde viven los secretos

- Únicamente en el entorno de ejecución, gestionado por operaciones (`vps_ops_claude`): variables del runtime/compose, nunca en Git ni en imágenes.
- Credenciales de Cloudflare, claves SSH, certificados del host y secretos reales de producción no se almacenan ni se solicitan en este repositorio (`docs/SERVER_ARCHITECTURE.md`).
- Los agentes del repositorio no acceden al VPS ni crean secretos reales.

## 2. Archivos `.env`

- Solo se rastrean ejemplos con marcadores de posición: `.env.example`, `.env.production.example` y `api/.env.example`. Se verifica con `git ls-files | grep -E '(^|/)\.env'`.
- `.gitignore` ignora `/.env*`, `/web/.env*` y `/api/.env*` salvo los `*.example`.
- El job `repository` de CI falla si se rastrea un `.env` real (paso "Check for tracked environment files").
- Cualquier variable nueva se documenta en un `*.example` con valor vacío o ficticio.

## 3. Qué nunca va al frontend

- Nada sensible en variables `VITE_*`: todo lo que lleva ese prefijo termina en el bundle público.
- Los únicos valores de analítica en el front son públicos por naturaleza: el identificador del sitio de Umami (`UMAMI_WEBSITE_ID`) y la URL del tracker (`UMAMI_TRACKER_URL`); se inyectan en runtime y no son secretos.
- El front no contiene tokens, claves de API ni credenciales; Laravel es la única fuente de contenido y de autenticación.

## 4. Marcadores de posición en CI

`.github/workflows/ci.yml` usa solo valores ficticios, en los jobs `backend` y `production-runtime`:

`APP_KEY` (base64 de ceros), `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD=ci-placeholder`, `MYSQL_ROOT_PASSWORD=ci-placeholder-root`, `MYSQL_TEST_DATABASE`, `MYSQL_TEST_USER`, `MYSQL_TEST_PASSWORD=ci-placeholder`, `MYSQL_TEST_ROOT_PASSWORD=ci-placeholder-root`, `APP_URL`, `COMPOSE_PROJECT_NAME`.

No hay `secrets.*` de GitHub con valores reales en ese flujo y no existe `.gitleaks.toml` (no hay allowlist que oculte hallazgos): el escaneo usa la configuración por defecto de gitleaks.

## 5. Contenido de las imágenes

- Sin secretos ni estado en runtime: el paso "Verify the images carry no secrets or runtime state" del job `production-runtime` busca `.env`, claves SSH, `.p12`, archivos de `storage/` y la carpeta `tests` en las tres imágenes y falla si aparece alguno.
- El job `security` escanea todo el historial con gitleaks (`--redact`, falla con código 1).

## 6. Rotación

### Credencial de administración
`php artisan portfolio:reset-admin-password <email>` (interactivo; rechaza el modo no interactivo; aplica la política de contraseñas; invalida el token "recordarme" y las sesiones de ese usuario). Lo ejecuta quien administra el entorno.

### APP_KEY (describir, no ejecutar)
Cambiar `APP_KEY` invalida todas las sesiones, cookies cifradas y cualquier dato cifrado con la clave anterior (la aplicación no guarda datos cifrados de negocio, pero se debe confirmar antes). Procedimiento a cargo de operaciones: generar clave nueva, actualizar el runtime, reiniciar la API, avisar de que se cerrarán las sesiones del admin y comprobar el login. La clave anterior solo se conserva si hay datos cifrados que migrar.

### Credencial de MySQL (nivel aplicación; la ejecuta operaciones)
1. Crear la nueva contraseña del usuario de la aplicación en MySQL (`ALTER USER`).
2. Actualizar la variable correspondiente en el runtime/compose.
3. Reiniciar la API; verificar `/up` y una lectura de la API pública.
4. Confirmar que MySQL sigue sin publicar puertos al host.
Si se rota la contraseña de root, aplicar lo mismo a la variable de root; el backup usa las credenciales del contenedor, no las guarda.

## 7. Respuesta ante incidentes (una página)

Si un secreto se filtra (commit, log, captura, chat):

1. **Contener**: tratar el secreto como comprometido; no esperar a limpiar el historial.
2. **Rotar** de inmediato según la sección 6 (y el proveedor correspondiente si no es de la aplicación). Cerrar sesiones activas.
3. **Evaluar el alcance**: revisar logs de acceso del periodo expuesto; confirmar que gitleaks (CI) detecta el hallazgo.
4. **Decidir sobre el historial**: reescribir historia solo con aprobación explícita de Luciano (es destructivo y no sustituye la rotación); si el repositorio es público, asumir que el valor ya fue copiado.
5. **Notificar**: a Luciano y a operaciones; si hay datos personales de terceros afectados, evaluar la obligación de avisar a los afectados.
6. **Cerrar**: registrar causa y corrección, y añadir una comprobación (test o regla de CI) que evite la repetición.
