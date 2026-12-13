# DEPLOYMENT.md — Contrato de release y handoff del portfolio

## Propósito

Este documento describe el contrato de aplicación y de release que el repositorio entrega al flujo operativo `vps_ops_claude`. No es un checklist para que un agente del repositorio instale, configure u opere el VPS: **ningún agente del repositorio entra al VPS**.

> **Nota:** el párrafo de estado de abajo (2026-10-23, era `v0.9.0`/`v0.9.1`) es histórico. El handoff vigente es la sección "Handoff operativo de `v1.0.0`"; su upgrade asume que operaciones corre `v0.9.2`, y el repositorio no conoce el estado real del VPS.
>
> **Estado actual (2026-10-23): el portfolio existe en producción.** Fue desplegado por operaciones, fuera de este repositorio, y hoy corre `portfolio-web` `v0.9.1`, `portfolio-api` y `portfolio-gateway` basados en `v0.9.0` (el gateway con un override temporal de operaciones que enruta `livewire.min.js`) y `mysql:8.4.11`. La release a desplegar a continuación es **`v0.9.2`** (mantenimiento y seguridad; ver su handoff más abajo). Los deployments posteriores siguen siendo responsabilidad de `vps_ops_claude`; el repositorio no los ejecuta. Los registros de `v0.9.0` y `v0.9.1` más abajo se conservan como historial de release.
>
> **Excepción de roadmap autorizada (2026-09-22).** `v0.9.0` se produjo por decisión humana explícita de Luciano para publicar el portfolio antes de cerrar los gates normales, porque lo necesita en su CV. **Fase 9 (seguridad y endurecimiento) y Fase 10 (pruebas y control de calidad) permanecen OPEN**; sus tareas no se marcaron como hechas. `v0.9.0` es una release desplegable y funcional, no el cierre del roadmap. `v1.0.0` queda reservada para cuando Fases 9 y 10 estén completas y la imagen social final esté integrada. Ver `ROADMAP.md`, sección de la excepción.

> **Estado de `v1.0.0` (2026-12-13): publicada. El deployment en el VPS NO fue ejecutado por este repositorio.** El tag anotado `v1.0.0` está sobre el commit de merge `fa32b30e290404062f0917a26710f1f8785334af` de `main`, existe el GitHub Release (https://github.com/Gonzalez-Luciano/portfolio-luciano/releases/tag/v1.0.0) y las tres imágenes están en GHCR; commit y digests están en el registro de releases y en el handoff de `v1.0.0` más abajo. Operaciones (`vps_ops_claude`) puede desplegar `v1.0.0` por digest exacto; el repositorio no conoce ni ejecuta el estado real del VPS. La versión anterior publicada es `v0.9.2`.

La secuencia de responsabilidad es:

1. Fases 0–10 completan funcionalidad, pruebas y seguridad.
2. **Fase 11 (repositorio):** runtime productivo verificado localmente, CI verde, workflow de release, tag versionado sobre `main`, GitHub Release cuando corresponda, imágenes en GHCR identificables por versión y commit, digests registrados y handoff en este documento. **Ahí el repositorio hace STOP.**
3. **`vps_ops_claude` (fuera del repositorio):** despliega exactamente esa release en el VPS, de forma manual/asistida y desde un contexto operativo separado.
4. **Fase 12 (lanzamiento):** consume la release preexistente y la confirmación externa de deployment, smoke y backup inicial. No crea tags, releases ni imágenes.

La topología compartida de referencia permanece en `docs/SERVER_ARCHITECTURE.md`. No se copian aquí las instrucciones de `vps_ops_claude`.

## Límites de responsabilidad

### Responsabilidad del repositorio

- Definir servicios y dependencias de la aplicación.
- Proporcionar un entorno Docker completo de desarrollo y pruebas (`compose.yaml`).
- Crear Dockerfiles productivos y un `compose.production.yaml` portable (Fase 11).
- Levantar y verificar localmente el runtime productivo: migraciones desde cero, import inicial, bootstrap administrativo, healthchecks, persistencia y smoke.
- Documentar variables, secretos requeridos (sin valores), persistencia, migraciones, bootstrap y health checks.
- Proporcionar comandos reproducibles de build, pruebas y smoke checks.
- Mantener CI y el workflow de release; crear el tag, la GitHub Release cuando corresponda y las imágenes GHCR con digests registrados.
- Documentar el contrato de rollback de aplicación e identificar los datos que requieren backup.
- Mantener el gateway Caddy interno como único entrypoint del proyecto.
- No incluir secretos reales ni credenciales de Cloudflare.

### Responsabilidad de operaciones (`vps_ops_claude`)

- Host, SSH, UFW, Docker del host y reboot recovery.
- Caddy global del VPS (`/srv/ingress`): site de `lucianogonzalez.dev` hacia `127.0.0.1:8000` y TLS de origen.
- Cloudflare: DNS proxied, SSL/TLS `Full (strict)` y controles de acceso opcionales.
- Crear `/srv/apps/portfolio` (checkout exacto del tag de release), `/srv/ops/portfolio/compose.vps.yaml` y `/srv/backups/portfolio`.
- Crear y custodiar los secretos productivos reales.
- Pull de imágenes por tag inmutable o digest exacto; migraciones, import inicial y bootstrap administrativo en producción.
- Backups, restores, monitoreo y rollback real.
- Smoke en producción, verificación pública y cierre del deployment.

## Frontera absoluta con el VPS

La fase del repositorio **termina al producir la release**. Ni en Fase 11 ni en ninguna otra tarea del repositorio un agente:

- abre SSH, se conecta al VPS ni usa PuTTY u otro acceso remoto;
- hace `git pull` bajo `/srv/apps`;
- crea `/srv/apps/portfolio`, `/srv/ops/portfolio` ni overrides reales del VPS;
- edita `/srv/ingress`, modifica el Caddy global, UFW, Cloudflare o DNS;
- crea secretos productivos reales o certificados del host;
- ejecuta migraciones contra producción o levanta contenedores en OVH;
- modifica backups reales o ejecuta un rollback real;
- hace smoke contra producción;
- configura deployment automático con GitHub Actions o runners con acceso al VPS.

## Contrato público

```text
Internet
    -> Cloudflare (DNS proxied, SSL/TLS Full (strict))
    -> Caddy GLOBAL del VPS :443                 (operaciones)
    -> http://127.0.0.1:8000
    -> gateway Caddy INTERNO del portfolio       (repositorio)
         ├── Front Vite + React (SPA)
         └── Laravel -> MySQL
```

- Hostname: `lucianogonzalez.dev`.
- Entry point del proyecto: `127.0.0.1:8000`, contrato entre aplicación y operaciones.
- Solo el gateway publica ese puerto; en el runtime productivo el bind es configurable con default loopback.
- El Caddy global, Cloudflare y el host no forman parte del Compose ni de este repositorio.
- No existe `cloudflared` ni Cloudflare Tunnel en la arquitectura.
- Ninguna credencial o API token de Cloudflare ingresa en este repositorio.

## Servicios y rutas

Stack conceptual entregado:

```text
portfolio-gateway
portfolio-web
portfolio-api
portfolio-mysql
```

Rutas del mismo origen:

```text
/            -> front; portfolio en español
/es          -> front; portfolio en español
/en          -> front; portfolio en inglés
/api/*       -> Laravel
/admin/*     -> Laravel / Filament
```

El gateway del portfolio es Caddy. `portfolio-api` sirve Laravel mediante Apache interno con `public/` como `DocumentRoot`; Caddy no monta ni interpreta archivos de Laravel.

El handoff de Fase 3 registra las rutas Laravel estructuradas y también las rutas públicas observadas que Filament, Livewire y media requieren. Los matchers se derivan de `route:list --json` más smoke checks reales; no se adivina ni se hardcodea el hash variable de Livewire. Web, API y MySQL usan DNS/redes internas de Docker; sus puertos internos no forman parte del contrato público.

Caddy usa su comportamiento normal de `Host` y forwarded headers. En producción cada request atraviesa dos proxies (Caddy global del VPS y gateway interno) antes de llegar al front o a Laravel. Fase 11 debe definir y verificar localmente el tratamiento de `Host`, protocolo reenviado y trusted proxies para esa cadena, sin configurar Cloudflare ni el Caddy global; operaciones confirma el comportamiento real durante el deployment.

## Redes y exposición

- Gateway, web y API comparten una red frontal específica del portfolio.
- API y MySQL comparten una red de datos específica del portfolio.
- MySQL no pertenece a la red frontal y no publica `3306` al host.
- Ningún servicio usa `network_mode: host` salvo una futura decisión operacional documentada.
- Redes, volúmenes y credenciales no se comparten con otros proyectos.
- Desde Fase 6, `web` no hace requests internas a `api`: el navegador pide `/api/*`, `/storage/*` y `/cv/*` al mismo origen y Caddy los enruta directo a `api`.

## Persistencia relevante

Datos no regenerables que operaciones debe persistir y respaldar:

- base MySQL del portfolio;
- media administrada por Laravel/Filament;
- CV administrados cuando el CMS los gestione localmente;
- cualquier otro archivo de aplicación declarado persistente en una fase posterior.

Los contenedores son reemplazables; eliminar o recrear un contenedor no debe borrar esos datos. La ubicación física final y la política de backup se deciden externamente después de inspeccionar el servidor.

### Fase 4 — dos volúmenes de media persistentes

Desde Fase 4 la persistencia de media se divide en dos volúmenes Docker con nombre, declarados en `compose.yaml`:

- `api_private_media` -> `storage/app/private` dentro del contenedor API. Contiene los originales privados de foto de Profile, imagen de Project, ícono de Technology, y **todo** PDF de CV. Nunca se sirve directamente; solo se lee por código de aplicación (copia a `public` cuando corresponde, o streaming controlado para CV).
- `api_public_media` -> `storage/app/public` dentro del contenedor API, expuesto vía el enlace estándar `public/storage`. Contiene únicamente copias públicas verificadas de foto/imagen/ícono cuyo dueño está `published` y `is_visible=true` en ese momento.

Ambos son volúmenes Docker nombrados y reemplazar o recrear el contenedor `api` no los borra. La API nunca escribe un asset owned (foto/imagen/ícono/CV) fuera de estos dos volúmenes, y el disco `public` nunca contiene un PDF de CV.

### Permisos de storage

El proceso Apache/PHP dentro del contenedor API necesita permisos de escritura sobre `storage/` (incluyendo ambos subárboles `app/private` y `app/public`) y `bootstrap/cache`, igual que en Fase 3. El entrypoint de la API ya administra esos directorios/permisos; no crea el enlace `public/storage` por sí mismo (ver Fase 3, sección de bootstrap). Un volumen de producción para `api_private_media`/`api_public_media` debe conservar esos mismos permisos de escritura del proceso de aplicación tras cualquier restore.

### Requisitos del almacén de caché

El contenido público (`PublicContentCache`) requiere que el almacén de caché configurado implemente `Illuminate\Contracts\Cache\LockProvider`; el servicio lo verifica en tiempo de ejecución y falla explícitamente en vez de degradar silenciosamente el contrato de bloqueo. En este repositorio:

- el servicio `api` de desarrollo fija `CACHE_STORE=file` en `compose.yaml`;
- `api/.env.example` y el default de Laravel (`config/cache.php`) usan `database` (que ya tiene su migración de tablas `cache`/`cache_locks`);
- el servicio `api-test` descartable fija `CACHE_STORE=array`, válido únicamente para pruebas de un solo proceso;
- las pruebas de concurrencia/lock de caché fuerzan explícitamente `file` o `database`, nunca `array`.

Tanto Laravel `FileStore` como `DatabaseStore` implementan `LockProvider`; ninguno requiere Redis. Un handoff de producción puede conservar `file` (un solo contenedor API con filesystem de caché compartido) o usar `database` (ya migrada); no debe seleccionarse un almacén sin soporte de lock (por ejemplo, un backend que no implemente `LockProvider`). Esto no es una decisión de operaciones externas: es un requisito de la propia aplicación que cualquier configuración de despliegue debe respetar.

### Almacén del limitador de peticiones

Los limitadores `public-api` (300/min por IP) y `cv-download` (30/min por IP) guardan sus contadores en el almacén `limiter` (`CACHE_LIMITER_STORE=limiter`, fijado en `compose.production.yaml`; no es un ajuste de operaciones). Usa la misma tabla `cache` de MySQL que `database`, pero a través de `App\Support\DeadlockRetryingDatabaseStore`, que reemite una operación que InnoDB abortó por deadlock (1213, SQLSTATE 40001): hasta 5 intentos por operación con una espera corta aleatoria, y nunca dentro de una transacción externa. Una espera de lock agotada (1205) no se reintenta: ya costó `innodb_lock_wait_timeout` y repetirla retendría el proceso de Apache durante minutos.

Motivo (hallazgo D-1 de la Fase D de v1.0.0): las 6 llamadas paralelas a `/api/v1` de una carga de página comparten la clave del limitador de esa IP. Cuando la fila del contador ya expiró, cada petición la lee como vencida, la borra y ejecuta `insert ignore into cache` sobre la misma clave primaria; los gap locks del chequeo de duplicados y los insert-intention locks se bloquean mutuamente, MySQL aborta una de las sentencias y la petición respondía HTTP 500. Con el almacén `database` sin reintento, `infra/validation/limiter-burst.sh` (20 rondas de 12 llamadas paralelas desde una IP, con los contadores envejecidos) da 66/240 respuestas 500; con `limiter`, 0/240. La prueba de regresión `RateLimiterStoreConcurrencyTest` reproduce lo mismo con 10 procesos reales contra MySQL: 40 rondas, cada una con el contador marcado como vencido y los 10 procesos liberados a la vez para un único golpe. Con `database` sin reintento falló en 12 de 12 ejecuciones (entre 35 y 70 golpes fallidos de 400); con `limiter` pasó en 10 de 10 (unos 15 s).

Se descartaron `file`, porque su `increment` es una lectura-modificación-escritura sin lock y pierde golpes concurrentes (38 de 251 contados en `RateLimiterStoreConcurrencyTest`), lo que debilitaría el límite; `array`, porque no se comparte entre procesos de Apache; y Redis u otro servicio, porque no hace falta. Sin `CACHE_LIMITER_STORE` el limitador usa el almacén por defecto (desarrollo: `file`; pruebas: `array`).

Comprobación en una pila desechable: `bash infra/validation/limiter-burst.sh <proyecto portfolio-v1-*> [rondas] [paralelas]`. El smoke incluye además una ráfaga paralela de 12 llamadas desde un mismo cliente que no debe devolver ningún 5xx ni 429; es una comprobación de contrato y por sí sola no reproduce la carrera de expiración.

### Nota de compatibilidad de lock atómico

El lock de reconstrucción (`public-content-rebuild:v1:{locale}:{endpoint}`) y el lock de mutación administrativa comparten el mismo almacén de caché configurado. Si el almacén de producción cambia de `file`/`database` a otro backend, ese backend debe seguir implementando `LockProvider` con semántica de adquisición atómica real (no una emulación de "mejor esfuerzo"); de lo contrario la garantía documentada en `docs/api/PUBLIC_API_V1.md` (una petición pública nunca ve una reconstrucción parcial ni contenido obsoleto tras una reducción de visibilidad) deja de sostenerse.

### Ruta de CV

`GET /cv/luciano-gonzalez-es.pdf` y `GET /cv/luciano-gonzalez-en.pdf` son rutas Laravel estables, registradas fuera de `/api/v1` (ver `infra/caddy/ROUTE_OWNERSHIP.md`, familia `/cv/*`). Sirven contenido de `api_private_media` mediante streaming autenticado por estado en cada request; no dependen de la caché pública ni de `/storage/*`. Operaciones no necesita configuración adicional para esta ruta más allá de lo ya cubierto por la persistencia de `api_private_media` y el mismo entrypoint/gateway existentes.

### Semilla de contenido (opcional, nunca automática)

`PortfolioContentSeeder` es explícito y nunca se ejecuta como parte de bootstrap, migración o despliegue. Cuando un operador decide cargarlo deliberadamente (por ejemplo, para revisión editorial en un entorno no productivo):

```bash
docker compose -f compose.production.yaml exec -T -u www-data api php artisan db:seed --class=PortfolioContentSeeder
```

Se ejecuta con `-T -u www-data` por la misma razón que la secuencia de primer deployment (ver más abajo).

El seeder es idempotente (`updateOrCreate` sobre claves/tipos propios aprobados), nunca publica ni hace visible nada, nunca crea `Project`, `CvDocument`, usuarios o secretos, y nunca sube ni copia un archivo a ningún disco. Ejecutarlo dos veces no duplica filas ni borra contenido no relacionado.

### Importación inicial guardada de contenido (Fase 5, un solo uso)

`php artisan portfolio:import-initial-content` (sin flags, opciones ni modos) es un comando guardado de **un solo uso** que, a diferencia del seeder anterior, no es repetible: está diseñado para ejecutarse exactamente una vez contra una base de contenido editorial recién migrada, y rechaza cualquier ejecución posterior. Este documento describe su contrato; no lo ejecuta, y no afirma que se haya ejecutado contra datos de producción — solo se ha verificado en un stack Docker de integración aislado (Tarea 13, evidencia completa en `docs/testing/PHASE_5_VERIFICATION.md`) con datos sintéticos de QA.

**Precondición (preflight, completamente no mutante, corre antes de cualquier escritura):**

- Exactamente los dos singletons estructurales pristinos de Fase 4: `profiles.default` y `site_configurations.default`, cada uno con `status=draft`, `is_visible=false`, `published_at=null` y **todas** sus columnas editoriales/de asset reales en `null`.
- Las doce tablas de contenido/pivote restantes literalmente vacías: `experiences`, `experience_highlights`, `work_cases`, `projects`, `technologies`, `expertise_areas`, `work_principles`, `professional_links`, `cv_documents`, `experience_technology`, `technology_work_case`, `project_technology`.

Cualquier desviación — un singleton no pristino, una fila extra de singleton, o cualquier fila en las doce tablas — rechaza el comando con un mensaje seguro y **no produce ningún cambio en base de datos ni en filesystem**. Esto se cumple también en cada reejecución posterior a un primer éxito, incluso después de que un administrador haya publicado o editado contenido: el comando no vuelve a encontrar la línea base pristina y se rechaza igual, por diseño. No es un seed repetible; es una compuerta de una sola apertura.

**Resultado en éxito:** los dos singletons existentes se llenan por `id` (nunca se reemplazan), se crean las colecciones del dataset aprobado, y la foto aprobada más ambos CVs aprobados se adjuntan mediante el mismo `AssetLifecycleService::replace()` que usa Filament. Cada registro creado/actualizado queda `status=draft`, `is_visible=false`, `published_at=null` sin excepción — el comando re-estampa este estado sin importar lo que el dataset traiga. La foto y los CV importados quedan en el mismo estado de ownership privado de Fase 4 (`photo_public_path` permanece `null`; la ruta de descarga de CV permanece no disponible) hasta que un humano publique a través del flujo normal de Filament.

**Compensación de filesystem:** si un paso posterior falla, la transacción hace rollback y el comando borra únicamente las rutas de storage privado que él mismo creó durante ese intento concreto — nunca un archivo preexistente, nunca nada en el disco público. Es una compensación pequeña y específica de este comando, no un framework genérico de transacciones de media.

**Entrada de assets, de solo lectura:** las tres fuentes de asset aprobadas (`docs/content/approved-assets/{professional-photo.jpg,cv-es.pdf,cv-en.pdf}`) se leen desde el propio repositorio, expuesto al contenedor API mediante un mount de Compose de solo lectura, `./docs:/var/www/docs:ro`, presente tanto en `api` como en `api-test`. Estos archivos nunca se copian a `web/public` ni a un volumen público; son entrada versionada y read-only, no un dato persistente que operaciones deba respaldar por separado.

**Secuencia humana requerida después de un import exitoso** (ningún paso de esta secuencia se ejecuta automáticamente por Fase 5):

1. Ejecutar el import una sola vez.
2. Revisar el contenido en borrador y ambos assets en Filament.
3. Completar los campos que todavía requieren aprobación humana (ver la brecha editorial documentada abajo).
4. Publicar a través de las acciones normales de publicación de Fase 4.
5. Fase 4 invalida su propia caché.
6. El API pública empieza a servir el contenido.

**Brecha editorial conocida, no resuelta por este comando:** no existe todavía organización/rol/fecha de inicio aprobados para ninguna `Experience` (queda `[]` tras el import); cada `WorkCase` solo tiene título y un párrafo de contexto aprobados, así que `problem/contribution/technical_approach/outcome` quedan `null` y ese caso no puede publicarse todavía; las ocho etiquetas `technology_*_label_{es,en}` del Site tampoco están aprobadas, así que el Site tampoco puede publicarse todavía; `Project` permanece deliberadamente vacío hasta Fase 7. Estas son decisiones editoriales humanas pendientes, no defectos de implementación, y bloquean la aceptación editorial de Fase 5 (spec §3.1) de forma independiente de que la implementación esté técnicamente completa.

## Variables y secretos

El repositorio proporciona archivos de ejemplo con placeholders y documentación de ownership. Los valores reales permanecen fuera de Git.

Categorías mínimas esperadas para producción:

- configuración no secreta del servidor de archivos estáticos del front;
- URL/origen público de la aplicación cuando corresponda;
- Laravel `APP_KEY` y configuración de entorno;
- credenciales MySQL específicas del portfolio;
- configuración de sesión, logs y filesystem;
- contrato del bootstrap administrativo interactivo, sin contener la contraseña.

No pertenecen al repositorio ni al entorno de aplicación:

- credenciales o API tokens de Cloudflare;
- credenciales de otros proyectos;
- configuración global del host;
- claves SSH, runners o secretos de automatización operativa.

## Build y runtime

La documentación de handoff debe permitir a operaciones identificar:

- versiones canónicas de Node.js, pnpm, PHP, Laravel, Filament y MySQL;
- comandos de instalación con lockfiles;
- comandos de build de `web` y validación de `api`;
- procesos y puertos internos esperados;
- archivos o volúmenes requeridos por cada servicio;
- señales de readiness/health y dependencias de arranque.

Fase 3 no crea targets de producción especulativos ni un Compose final del servidor. Las definiciones de desarrollo deben evitar supuestos exclusivos de Windows y mantener límites claros sobre los que Fase 11 construye el runtime productivo. Ese runtime (Dockerfiles productivos y `compose.production.yaml`) lo crea el propio repositorio y se verifica localmente antes de la release; operaciones solo agrega el override del VPS.

Desde Fase 6, `web` es una SPA Vite: `pnpm build` genera archivos estáticos en `web/dist` sin depender de Laravel, y el contenido se pide en el navegador a la API pública. Por eso el build de imagen de producción de `web` nunca requiere que el API de producción esté disponible. Fase 11 define cómo se sirven esos archivos detrás del gateway (el gateway no sirve archivos de aplicación directamente).

La validación local de aceptación usa Caddy `2.11.9-alpine`, Node `24.23.0`,
pnpm `11.20.0`, Vite 8 con React 18, PHP `8.5.13`, Laravel `13.46.0`, Filament
`5.12.5` y MySQL `8.4`. Los puertos internos son Caddy `80`, Vite `5173`,
Apache/Laravel `80` y MySQL `3306`; el único publish local es Caddy
`127.0.0.1:8000`. Las señales de aplicación entregadas son Caddy
`/__gateway/health`, Vite `GET /`, Laravel `/up` y `mysqladmin ping`.

El bootstrap local instala desde lockfiles en los volúmenes vacíos, espera
health, ejecuta migraciones y crea explícitamente `public/storage` solo después
de comprobar que un enlace existente es no versionado. El entrypoint de API no
crea ese enlace. El bootstrap administrativo es separado e interactivo.
Fase 11 traslada este contrato al runtime productivo y lo verifica en local;
operaciones aplica el override del VPS y ejecuta el deployment. El repositorio
no ejecuta acciones de host.

## Migraciones y bootstrap

- Las migraciones de Laravel son la fuente reproducible del esquema.
- Desarrollo y pruebas deben construir una base limpia mediante migraciones.
- Producción usa migraciones no destructivas ejecutadas conscientemente por operaciones.
- Nunca se programa `migrate:fresh`, resets o seeds destructivos contra datos persistentes de producción.
- Los seeds normales contienen solo datos seguros y no crean credenciales.
- En desarrollo, el primer administrador de Filament se crea mediante `php artisan portfolio:bootstrap-admin`, un comando interactivo create-only con password oculto y confirmación.
- El comando rechaza duplicados/estados ambiguos, no actualiza usuarios y no imprime ni registra secretos.
- En producción, el operador ejecuta el mismo comando interactivo dentro del contenedor API del runtime productivo; Fase 11 verifica ese flujo en local. Un mecanismo no interactivo no forma parte del contrato vigente y requeriría una decisión explícita documentada antes de implementarse.

Las unidades persistentes relevantes son MySQL y, desde Fase 4, los dos
volúmenes de media descritos arriba: `api_private_media`
(`storage/app/private`, incluyendo todo CV) y `api_public_media`
(`storage/app/public`). `web_node_modules` y `api_vendor` son cachés
regenerables. `mysql-test` usa `tmpfs`, no entra en backups y no contiene
datos de desarrollo.

Las migraciones de Fase 4 son puramente aditivas: crean tablas y columnas
nuevas, no alteran ni eliminan estructura de Fases 1–3. `migrate` en
producción permanece seguro sin pasos de compatibilidad especiales
adicionales a los ya vigentes.

## Health checks y smoke checks

El contrato debe definir checks que no revelen secretos para:

- MySQL readiness;
- proceso Laravel;
- endpoint de salud de la API;
- servicio del front;
- gateway y rutas principales.

### Smoke local del runtime productivo (Fase 11, repositorio)

Contra el stack levantado localmente con `compose.production.yaml`, desde una base fresca:

- `/` responde con el front en español;
- `/es` y `/en` responden;
- `/api/v1` y los endpoints públicos localizados responden con el contrato esperado;
- `/admin` responde y requiere autenticación;
- `/storage/*` y `/cv/*` responden según el estado de publicación;
- migraciones, import inicial y bootstrap administrativo funcionan;
- los datos persisten tras restart y recreate;
- MySQL no es alcanzable desde el host;
- el gateway es el único puerto publicado por el proyecto.

### Smoke en producción (operaciones, fuera del repositorio)

Después del deployment, ejecutado por `vps_ops_claude` y nunca por un agente del repositorio, a través de `https://lucianogonzalez.dev`:

- `/` responde con el front en español;
- `/es` y `/en` responden;
- `/api/v1` responde con el contrato base esperado;
- `/admin` responde y requiere autenticación;
- MySQL no es alcanzable desde el host ni Internet;
- el gateway es el único puerto publicado por el proyecto, sobre loopback.

## Cabeceras de seguridad y HSTS

El gateway interno del portfolio (`infra/caddy/Caddyfile.production`) añade en cada respuesta `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` y `Cross-Origin-Opener-Policy`; las rutas de administración llevan además su Content-Security-Policy. La Content-Security-Policy de los documentos del frontend la emite el runtime web. El gateway oculta la identidad del servidor de aplicación (Apache) y no la reenvía.

El gateway **no** emite `Strict-Transport-Security`: habla HTTP plano en loopback y HSTS corresponde al borde TLS, administrado por operaciones (Cloudflare y/o el Caddy global). Recomendación para operaciones: activar en ese borde `Strict-Transport-Security: max-age=31536000; includeSubDomains`. `preload` solo tras una decisión deliberada (es difícil de revertir); el TLD `.dev` ya está precargado como HTTPS-only por los navegadores. Operaciones debe verificar además que ninguna de estas cabeceras salga duplicada desde el borde y el gateway.

## Logs

- Laravel, el front y el gateway escriben a stdout/stderr o a destinos documentados compatibles con contenedores.
- Los logs no contienen secretos, credenciales, datos financieros reales ni información confidencial.
- Rotación, retención, recolección y acceso en producción pertenecen a operaciones externas.

## Backup y rollback: información entregada

El repositorio identifica qué datos necesitan backup y qué migraciones pueden afectar compatibilidad. Operaciones define rutas físicas, agenda, retención, copia externa y restore.

Antes del lanzamiento, el cierre de deployment de operaciones debe confirmar:

- backup inicial de MySQL y media;
- restore probado según el workflow operacional;
- release, commit y digests desplegados;
- ruta para volver a una versión anterior;
- tratamiento de migraciones incompatibles;
- smoke checks posteriores al rollback.

### Frontera de backup/restore de assets (Fase 4)

Siguiendo la misma frontera que `docs/SERVER_ARCHITECTURE.md` ya establece para MySQL, el repositorio identifica qué debe respaldarse pero no ejecuta backups:

- **Debe respaldarse:** el contenido de `api_private_media` (todo original privado de foto/imagen/ícono, y todo PDF de CV — sin esto el asset se pierde de forma irrecuperable) y `api_public_media` (copias públicas verificadas; regenerables desde el original privado por la propia aplicación, pero su backup evita una ventana de imagen faltante tras un restore).
- **Responsabilidad externa:** rutas físicas de backup, agenda, retención, copia externa/offsite y el restore mismo del contenido de esos volúmenes, exactamente igual que para el volumen de datos de MySQL. El repositorio no ejecuta ni programa esa copia.
- Un restore de `api_private_media` sin el `api_public_media` correspondiente es seguro: la aplicación no recrea automáticamente copias públicas al arrancar, así que un asset publicado antes del backup queda con imagen ausente hasta la próxima operación de publicación/edición sobre ese registro. Esto no es un error de aplicación a corregir; es el comportamiento esperado de un asset "propio" sin daemon de reconciliación (explícitamente fuera de alcance, spec sección 22).

### Procedimiento de backup y restore de datos de aplicación

El repositorio incluye scripts portables, probados de forma desechable (evidencia en `docs/testing/V1_BACKUP_RESTORE.md`), que respaldan y restauran los datos de aplicación de un proyecto Compose del portfolio. No contienen rutas del host: operaciones decide dónde se guardan los artefactos, la agenda, la retención y la copia externa (el árbol de backups del VPS es de operaciones y este repositorio nunca lo toca) y adapta los scripts a su entorno.

- `infra/backup/backup.sh <proyecto-compose> <directorio-salida>` genera `mysql.sql.gz` (`mysqldump --single-transaction --routines --no-tablespaces` ejecutado dentro del contenedor `mysql`, con las credenciales del propio contenedor: no se imprimen ni pasan por la línea de comandos del host), `api_private_media.tar.gz`, `api_public_media.tar.gz` (volúmenes `<proyecto>_api_private_media` y `<proyecto>_api_public_media` montados en solo lectura en un contenedor descartable, con `--numeric-owner`) y `MANIFEST.sha256`. Rechaza un directorio de salida no vacío y borra la salida parcial si algo falla. Crea el directorio y los artefactos con `umask 077` (directorio `0700`, archivos `0600`): contienen el hash del administrador, sesiones, borradores y media privada, de modo que ningún otro usuario del host debe poder leerlos.
- `infra/backup/restore.sh <proyecto-compose> <directorio-entrada> [--force] [--skip-public-media]` verifica el manifiesto antes de tocar nada, rechaza un destino con tablas con filas o volúmenes con contenido salvo `--force` (que primero vacía el destino), importa el dump, extrae los volúmenes y fuerza `www-data` (uid/gid 33) con `chmod -R ug+rwX`, el mismo esquema que aplica `production-entrypoint.sh` en cada arranque de la API. `--skip-public-media` restaura base y media privada y deja vacío el volumen público.
- Ambos scripts solo aceptan proyectos `portfolio-v1-*`. Operaciones, al adaptarlos, fija `PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1` de forma deliberada para su proyecto real; las pruebas de este repositorio nunca lo hacen.

Semántica de `--force` y ventana de fallo: antes de borrar nada, `restore.sh` verifica el manifiesto, la integridad gzip y el cierre `-- Dump completed` del dump, de modo que un dump truncado aborta sin cambios. Con `--force`, después se borran las tablas y los archivos del destino y se importa; si la importación falla en ese punto (por ejemplo, error de servidor o de credenciales) el destino queda **vacío o parcial** y el script lo dice explícitamente (exit 5): hay que repetir el restore con un dump válido y `--force`. No existe importación de prueba en una base de scratch porque el usuario de la aplicación no puede crear bases. Las comprobaciones de "destino vacío" fallan cerradas: si una consulta o una sonda de volumen falla, el restore aborta (exit 4) en lugar de asumir "vacío". `backup.sh` nunca borra un directorio de salida preexistente: solo elimina los artefactos parciales que escribió.

Orden de restore: detener la escritura de la API (`stop api`) -> restore de la base y de la media (`restore.sh`) -> iniciar la API -> `infra/validation/smoke-production.sh`. Limitaciones: es un backup lógico sin recuperación a un punto en el tiempo; `--single-transaction` da una base consistente, pero la media no es consistente con ella salvo que se pausen las escrituras durante el backup.

### Advertencias de rollback (Fase 4)

- `key_locked` es de una sola dirección durante la vida de una fila: `PublishContent` la fija a `true` en la primera publicación y ningún código la vuelve a `false`. Revertir a una versión de aplicación anterior no revierte ese estado en la base de datos; una fila publicada antes del rollback permanece con la clave bloqueada.
- Las migraciones de Fase 4 son aditivas (tablas nuevas, sin `ALTER`/`DROP` sobre tablas de Fases 1–3). Un rollback de aplicación a una versión pre-Fase-4 con la base de datos ya migrada a Fase 4 deja tablas nuevas sin uso, pero no rompe el esquema previo; no se requiere una migración `down` destructiva para un rollback seguro de código.
- Ningún rollback de código elimina archivos de `api_private_media`/`api_public_media` por sí mismo; la limpieza de esos volúmenes sigue siendo responsabilidad explícita de operaciones si realmente se desea revertir contenido, no solo código.

## Runtime productivo (entregado en Fase 11)

El runtime productivo existe, es portable y fue verificado localmente. Los archivos que lo componen:

| Artefacto | Ruta |
|---|---|
| Compose productivo portable | `compose.production.yaml` |
| Entrada de entorno de ejemplo | `.env.production.example` |
| Imagen frontend | `infra/docker/web/Dockerfile` |
| Config estática del frontend | `infra/docker/web/Caddyfile` |
| Materialización de runtime-config | `infra/docker/web/entrypoint.sh` |
| Imagen backend | `infra/docker/api/Dockerfile.production` |
| Arranque backend | `infra/docker/api/production-entrypoint.sh` |
| PHP productivo | `infra/docker/api/php-production.ini` |
| Imagen gateway interno | `infra/docker/gateway/Dockerfile` |
| Rutas del gateway productivo | `infra/caddy/Caddyfile.production` |
| Smoke reproducible | `infra/validation/smoke-production.sh` |
| Concurrencia del limitador (pila desechable) | `infra/validation/limiter-burst.sh` |

### Topología del runtime

```text
127.0.0.1:8000 (único puerto publicado)
  -> gateway  (Caddy, red front)          imagen propia, Caddyfile.production baked
       ├── web  :8080  (red front)        Caddy static file server sobre el build de Vite
       └── api  :80    (redes front+data) Apache + PHP 8.5, Laravel + Filament
                └── mysql :3306 (solo red data, sin puerto publicado)
```

Decisiones cerradas al implementar la fase:

- **Frontend productivo:** build stage (Node 24.23.0 + pnpm 11.20.0, `tsc --noEmit && vite build`, más `verify:build`) seguido de un runtime estático Caddy. No hay proceso Node, HMR ni dependencias de desarrollo en la imagen publicada, y el código fuente no viaja en la capa final.
- **Puerto interno del frontend:** `8080`. El `5173` del entorno de desarrollo es del servidor Vite y no existe en producción.
- **Assets aprobados del import inicial:** se hornean en la imagen del API en `/var/www/docs/content/approved-assets`, que es exactamente donde el importador los resuelve vía `base_path('../docs/...')`. Producción ya no depende del bind mount `./docs` de desarrollo. Son entrada versionada de solo lectura, no dato persistente a respaldar.
- **Almacén de caché productivo:** `database`, que implementa `LockProvider` y ya tiene su migración. `file` sigue siendo válido; un backend sin `LockProvider` no.
- **`Host`, protocolo reenviado y trusted proxies:** Laravel confía únicamente en rangos privados (`TRUSTED_PROXIES`, default `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,127.0.0.0/8`); un valor con comodín se descarta. El API no publica puerto y solo es alcanzable a través del gateway, así que un cliente público nunca puede presentar una de esas direcciones. Se confían `X-Forwarded-For` y `X-Forwarded-Proto`; **`X-Forwarded-Host` NO se confía**, porque Caddy ya reenvía el `Host` original y confiar en la variante reenviada permitiría envenenar las URLs generadas. Verificado en local: con `X-Forwarded-Proto: https` sobre el `Host` real, Filament emite `https://lucianogonzalez.dev/...`; sin esta configuración emitía `http://`, lo que habría roto el panel detrás de TLS. Cubierto por `api/tests/Feature/TrustedProxyTest.php`.

  > **Nota para operaciones — IP del cliente y rate limiting.** Symfony recorre `X-Forwarded-For` de derecha a izquierda y se detiene en el primer salto no confiable. Cloudflare es una red pública, así que si el Caddy global no la trata explícitamente, el `request->ip()` que ven los rate limiters (`public-api` 300/min y `cv-download` 30/min, en `api/app/Providers/AppServiceProvider.php`) será **la IP del edge de Cloudflare, no la del visitante**, y todos los visitantes de un mismo PoP compartirán cupo. Para obtener la IP real, el Caddy global debe declarar Cloudflare en sus propios `trusted_proxies` y reenviar `header_up X-Forwarded-For {http.request.client_ip}`. Esto pertenece a operaciones; el repositorio no lo configura. No es una vulnerabilidad: la dirección sigue sin ser falsificable, solo es menos granular.
- **Nombres GHCR:** `ghcr.io/gonzalez-luciano/portfolio-web`, `portfolio-api` y `portfolio-gateway`. MySQL usa la imagen oficial `mysql:8.4.13`, deliberadamente fijada a patch; no se construye una imagen propia de MySQL.
- **Rutas no cacheadas:** no se ejecuta `route:cache`. `routes/web.php` y `routes/api.php` registran acciones closure, que Laravel no puede serializar. Sí se cachean configuración y vistas, en el arranque del contenedor, cuando las variables de entorno ya están presentes.

### Lo que el arranque del contenedor hace y no hace

El entrypoint del API prepara directorios y permisos de `storage/` y `bootstrap/cache`, exige `APP_KEY`, rechaza arrancar con `APP_DEBUG` activo bajo `APP_ENV=production`, y cachea configuración y vistas.

**Nunca** ejecuta migraciones, seeders, el import inicial ni el bootstrap administrativo: son acciones explícitas del operador, documentadas más abajo.

### Requisitos que el runtime cumple

- Dockerfiles específicos de producción; no se reutilizan ciegamente las imágenes de desarrollo.
- `compose.production.yaml` portable y separado de `compose.yaml`: sin bind mounts de código, watchers/HMR ni dependencias de desarrollo.
- Servicios: gateway Caddy interno, front (archivos estáticos de la SPA Vite), Laravel y MySQL. Las imágenes propias (frontend, backend y gateway según la arquitectura real) y sus nombres GHCR se definen al implementar; MySQL usa una imagen oficial fijada deliberadamente.
- Solo el gateway publica un puerto, con bind configurable y default `127.0.0.1:8000`.
- Redes propias del portfolio; MySQL pertenece solo a la red de datos.
- Volúmenes persistentes: datos MySQL, `api_private_media` y `api_public_media`.
- Restart policies apropiadas y healthchecks reales por servicio.
- Configuración productiva sin secretos embebidos; sin rutas `/srv`, configuración de Cloudflare ni del Caddy global.
- Almacén de caché con `LockProvider` (ver "Requisitos del almacén de caché").
- Materialización futura y atómica de la configuración pública opcional
  `/runtime-config.json` a partir de valores de runtime. Con la analítica
  apagada el archivo contiene `{}` y se sirve como `200` `application/json`
  (nunca `404`); ambos estados llevan `Cache-Control: no-store`. Valores ausentes o parciales dejan la analítica
  inequívocamente `OFF` y no afectan health.
- La materialización debe permitir cambiar la configuración de runtime con la
  misma imagen y digest del frontend, sin recompilar Vite, crear un tag ni
  publicar otra release. Los valores de Umami no se incorporan al build ni se
  convierten en secretos del frontend.

### Verificación local del runtime productivo (2026-09-22)

Ejecutada con un proyecto Compose aislado (`portfolio-production-test`) sobre
`127.0.0.1:28000`, sin tocar el stack de desarrollo, desde una base de datos
vacía. Evidencia resumida:

| Comprobación | Resultado |
|---|---|
| `docker compose -f compose.production.yaml config` | VALID |
| Build de las tres imágenes propias | PASS |
| Arranque con `--wait` (health de los 4 servicios) | PASS |
| `php artisan migrate --force` desde base fresca | PASS, 15 migraciones |
| `portfolio:import-initial-content` (primera ejecución) | PASS |
| `portfolio:import-initial-content` (segunda ejecución) | rechazada, sin cambios |
| Bootstrap administrativo interactivo en la imagen productiva | prompts operativos; completarlo requiere TTY real del operador |
| Smoke `infra/validation/smoke-production.sh` | 40/40 PASS |
| `runtime-config.json` OFF | `404` + `Cache-Control: no-store` (contrato histórico de esta verificación; desde v1.0.0 (P-1) es `200` con cuerpo `{}` + `no-store`) |
| `runtime-config.json` ON (mismo image id, sin rebuild) | `200` + `no-store` + JSON válido |
| Configuración parcial/inválida/nil-UUID | analítica OFF (en esta verificación `404`; desde v1.0.0 (P-1) `200` con `{}`) |
| Persistencia tras `restart` | PASS |
| Persistencia tras `down` + `up` (recreate) | PASS, smoke 40/40 de nuevo |
| MySQL alcanzable desde el host | NO (sin port binding) |
| Puertos publicados por el proyecto | solo gateway, loopback |
| Secretos, `.env`, `.git`, `node_modules`, tests en las imágenes | ninguno |

El smoke cubre: health del gateway; `/` y `/en` con refresh directo, `lang` y
canonical correctos; redirecciones `308` de `/es`, `/es/` y `/en/`; `sitemap.xml`;
`robots.txt`; los cuatro favicons; `404` real con cuerpo estático y
`X-Robots-Tag`; assets y media inexistentes con `404`; ausencia de las rutas del
servidor de desarrollo; contrato `no-store` de `runtime-config.json`; `/api/v1` y
su envelope de error; locales soportados y no soportados; `/up`; y `/admin`
exigiendo autenticación y no indexable.

## Release, imágenes y digests

Orden obligatorio:

```text
main aprobada
  -> CI verde
  -> runtime productivo local PASS
  -> smoke local PASS
  -> tag versionado sobre main (por ejemplo v1.0.0)
  -> workflow de release
  -> GitHub Release si corresponde
  -> imágenes en GHCR
  -> versiones y digests registrados
  -> handoff a operaciones
  -> STOP
```

Reglas:

- Cada imagen es identificable al menos por versión de release y por commit SHA.
- `latest`, si existe, es solo comodidad: producción nunca depende exclusivamente de `latest`.
- El deployment usa tags inmutables o, preferentemente, digests exactos.
- Las imágenes no contienen `.env`, claves, tokens, passwords, secretos ni artefactos temporales innecesarios.
- El workflow de release usa permisos mínimos y nunca accede al VPS.

### Registro de releases

| Release | Commit | Imagen | Digest | Migraciones/schema incluidos |
|---|---|---|---|---|
| `v0.9.0` | `ac3ae1a5dba4a2dc37fcb589ff2c6301a287c6e0` | `ghcr.io/gonzalez-luciano/portfolio-web:v0.9.0` | `sha256:7a2396917fa0eb7bc4758bbf3c966a03b124c63ad9bbae071a952f517bb35210` | Schema hasta `2026_09_15_000005_add_location_to_profiles` |
| `v0.9.0` | `ac3ae1a5dba4a2dc37fcb589ff2c6301a287c6e0` | `ghcr.io/gonzalez-luciano/portfolio-api:v0.9.0` | `sha256:482579e1957487a991966ab1b9cf5bb7a911bcffb5006d70abd2e5bc40da4b83` | Schema hasta `2026_09_15_000005_add_location_to_profiles` |
| `v0.9.0` | `ac3ae1a5dba4a2dc37fcb589ff2c6301a287c6e0` | `ghcr.io/gonzalez-luciano/portfolio-gateway:v0.9.0` | `sha256:228fd25fc15ecf02e441d3cce5eb5aaf634fd20517a8dafa4b917574aac369f0` | — |
| `v0.9.1` | `ce2afd46d96939e2e9e11b3e57f378f487e75021` | `ghcr.io/gonzalez-luciano/portfolio-web:v0.9.1` | `sha256:209cc5ff75b335ef81ec05b8ab0e25680710b982b2deab20b6310e976eb70d75` | Schema hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |
| `v0.9.1` | `ce2afd46d96939e2e9e11b3e57f378f487e75021` | `ghcr.io/gonzalez-luciano/portfolio-api:v0.9.1` | `sha256:d3f2731cb4f18e50b9d0c8dee4cc62ad5b039c125ab5e3ef7da85eb686d94c49` | Schema hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |
| `v0.9.1` | `ce2afd46d96939e2e9e11b3e57f378f487e75021` | `ghcr.io/gonzalez-luciano/portfolio-gateway:v0.9.1` | `sha256:2e66e886ebc54ea0b566faedbadb39ab4da34aff3c498262e91a6e92296f0efa` | — |
| `v0.9.2` | `bca7fb296e13219f40c2c73392e970e2f1101641` | `ghcr.io/gonzalez-luciano/portfolio-web:v0.9.2` | `sha256:5c42e37bfa70fa2fe331a2488e04870d820d66a929523fba18697b4b73a826ec` | Schema hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |
| `v0.9.2` | `bca7fb296e13219f40c2c73392e970e2f1101641` | `ghcr.io/gonzalez-luciano/portfolio-api:v0.9.2` | `sha256:003328d0a31d581a58d5fb76cce3e5a18f136202923c99835ad28996073ad5a5` | Schema hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |
| `v0.9.2` | `bca7fb296e13219f40c2c73392e970e2f1101641` | `ghcr.io/gonzalez-luciano/portfolio-gateway:v0.9.2` | `sha256:1c15da8f1a3d8bd4b3a398840f0d50263a402030c0a54afa3206d16714d1c576` | — |
| `v1.0.0` | `fa32b30e290404062f0917a26710f1f8785334af` | `ghcr.io/gonzalez-luciano/portfolio-web:v1.0.0` | `sha256:04faab76dafddf81c53c91b339e5271a7c3cdaaf24f6b2b060db88fa787f8326` | Sin migraciones nuevas: schema hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |
| `v1.0.0` | `fa32b30e290404062f0917a26710f1f8785334af` | `ghcr.io/gonzalez-luciano/portfolio-api:v1.0.0` | `sha256:2508b95eda62aed37606d1dce5df0dbd505afd679b2cf03d0f2e1e71139497b6` | Sin migraciones nuevas (igual que arriba) |
| `v1.0.0` | `fa32b30e290404062f0917a26710f1f8785334af` | `ghcr.io/gonzalez-luciano/portfolio-gateway:v1.0.0` | `sha256:63a84042f4c891f396e8eebfb295042b7c65f5f194dabb809489dad5ade2cb5e` | — |

Los digests de `v1.0.0` son los del índice de la imagen (`linux/amd64`). Cada imagen lleva los tags `v1.0.0`, `sha-fa32b30e290404062f0917a26710f1f8785334af` y `latest`; `v1.0.0` y `sha-<commit>` resuelven al mismo digest en las tres. Las etiquetas OCI `org.opencontainers.image.version=v1.0.0` y `org.opencontainers.image.revision=fa32b30e290404062f0917a26710f1f8785334af` se verificaron en la configuración de cada imagen. Los paquetes de GHCR son públicos.

MySQL no se versiona con la release: usa la imagen oficial `mysql:8.4.13`.

## Handoff operativo de `v1.0.0`

**Estado: publicada (2026-12-13); deployment en el VPS NO ejecutado.** Este handoff describe la release `v1.0.0` ya publicada. No es un permiso de deployment ni un registro de que ocurrió: operaciones despliega por digest exacto, desde su propio contexto. Ningún valor real de secreto aparece aquí. El repositorio no ejecuta nada de esto.

### Identidad de la release

- Tag: `v1.0.0` (anotado, sobre el commit de merge a `main`).
- Commit: `fa32b30e290404062f0917a26710f1f8785334af` (merge del PR #3 a `main`).
- GitHub Release: https://github.com/Gonzalez-Luciano/portfolio-luciano/releases/tag/v1.0.0
- Workflow de release: run `49139260579`, success. CI sobre `main`: run `49138490304`, success.
- Verificación posterior: las tres imágenes se instalaron por digest en un proyecto Compose local aislado y el smoke dio 181/181 (analítica apagada).
- Imágenes (los tags `v1.0.0` y `sha-<commit>` deben resolver al mismo digest; desplegar por digest):

```text
ghcr.io/gonzalez-luciano/portfolio-web     @ sha256:04faab76dafddf81c53c91b339e5271a7c3cdaaf24f6b2b060db88fa787f8326
ghcr.io/gonzalez-luciano/portfolio-api     @ sha256:2508b95eda62aed37606d1dce5df0dbd505afd679b2cf03d0f2e1e71139497b6
ghcr.io/gonzalez-luciano/portfolio-gateway @ sha256:63a84042f4c891f396e8eebfb295042b7c65f5f194dabb809489dad5ade2cb5e
```

El `.env.production.example` referencia los tags `v1.0.0` solo como ejemplo; producción fija los digests de arriba en el override de operaciones.

### Cambios desde `v0.9.2`

Fuente de verdad de cada punto: `docs/testing/V1_*.md`, `docs/security/*` y `ROADMAP.md`.

- **Imagen social.** Tarjeta `1200 × 630` aprobada por Luciano; las shells `/` y `/en` emiten `og:image` y `twitter:image`; el build exige la tarjeta (`verify:build --require-social`).
- **Seguridad de dependencias y de imágenes base.** Composer 69 advisorías a 0 y pnpm 10 a 0; PHP `8.5.13`, Caddy `2.11.9`, Node `24.23.0` (solo build) y **MySQL `8.4.13`** (antes `8.4.11`).
- **Cabeceras y CSP.** El gateway y el runtime web emiten `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` y `Cross-Origin-Opener-Policy`; los documentos del frontend llevan una CSP sin `unsafe-inline`/`unsafe-eval`; el panel solo lleva `frame-ancestors`, `object-src` y `base-uri` (Livewire/Alpine necesitan `eval`). Sin HSTS en el gateway (ver abajo).
- **Sesión y administración.** Cookie de sesión `Secure` por defecto (`SESSION_SECURE_COOKIE`), política de contraseñas, comando `portfolio:reset-admin-password`, notificaciones de Filament sin mensajes internos, identidad de Apache oculta, reglas de subida temporal de Livewire.
- **Límite de la API pública.** 300 peticiones/min por IP (antes 60) y almacén `limiter` (`DeadlockRetryingDatabaseStore`) que evita respuestas 500 por deadlock en cargas paralelas (hallazgo D-1).
- **Escena de scroll.** El banco de frames WebCodecs queda desactivado (`FRAME_BANK_ENABLED = false`; diferido a `v1.0.1`): la escena usa solo `video.currentTime` y el MP4 ya no se descarga dos veces; `/media/*` sale con `Cache-Control: public, max-age=86400` y nombres sin hash, por lo que **reemplazar un archivo de `web/public/media` exige renombrarlo** (p. ej. `-v4` a `-v5`) y actualizar su referencia, o los navegadores seguirán sirviendo la copia en caché hasta 24 h. El bucle de animación es bajo demanda (sin trabajo en reposo ni con la pestaña oculta).
- **Analítica.** Con la analítica apagada, `/runtime-config.json` responde `200` con `{}` y `Cache-Control: no-store` (antes `404`). Contrato del tracker en `docs/runbooks/UMAMI.md`.
- **Backup/restore.** `infra/backup/backup.sh` y `restore.sh` con prueba de punta a punta.
- **Herramientas de verificación** (no afectan el runtime): oxlint, Pint, Larastan nivel 1, Playwright, axe, gitleaks y las auditorías en CI.

### Esquema

Sin cambios. No hay migraciones nuevas desde `v0.9.2`: la última sigue siendo `2026_09_15_000005_add_location_to_profiles`. El almacén `limiter` reutiliza la tabla `cache` existente. No hay cambios de contenido: no hay importación inicial ni seeders en el upgrade.

### Variables nuevas o modificadas

| Variable | Dónde | Detalle |
|---|---|---|
| `SESSION_SECURE_COOKIE` | servicio `api`; opcional, default `true` | La cookie de sesión del panel es `Secure`. Producción termina TLS en el Caddy global, así que el default es correcto; poner `false` solo para comprobaciones HTTP en un host que no sea loopback (los navegadores aceptan `Secure` sobre `http://127.0.0.1`, Safari puede rechazarla). |
| `CACHE_LIMITER_STORE` | servicio `api`; fijado en `compose.production.yaml` (`limiter`) | No es un ajuste de operaciones: no sobrescribirlo. |
| `UMAMI_TRACKER_URL`, `UMAMI_WEBSITE_ID` | servicio `web`; públicas, sin cambio de contrato | Ambas válidas o analítica OFF (ver abajo). |

Las demás variables no cambian. `TRUSTED_PROXIES` mantiene su valor por defecto.

### Upgrade desde la versión que operaciones tenga desplegada

Se asume `v0.9.2` como punto de partida (la última release publicada antes de esta). Si producción todavía corre una versión anterior, aplicar primero el handoff de esa versión; el repositorio no conoce el estado real del VPS.

> **No hace falta ejecutar `php artisan migrate`** en este upgrade (no hay migraciones; ejecutarlo sería un no-op) **y no deben ejecutarse** `portfolio:import-initial-content`, seeders, `portfolio:bootstrap-admin`; borrar la base; recrear, borrar o resetear `mysql_data`, `api_private_media` o `api_public_media`.

Ejecutado por operaciones, fuera del repositorio:

1. Respaldar `mysql_data`, `api_private_media`, `api_public_media` y el override actual (puede apoyarse en `infra/backup/backup.sh` adaptado, ver "Procedimiento de backup y restore de datos de aplicación").
2. Hacer checkout del tag `v1.0.0` y fijar en el override los tres digests de `v1.0.0`.
3. Verificar que el override no conserve el bind mount temporal del gateway que `v0.9.2` ya hizo innecesario.
4. Descargar y recrear `api`, `gateway` y `web`. **MySQL `8.4.13`:** `compose.production.yaml` pasa la imagen de `mysql:8.4.11` a `8.4.13` (parche dentro de la línea LTS 8.4). Operaciones decide si recrea `mysql` en este despliegue o lo difiere; si lo recrea, el volumen `mysql_data` se conserva y debe haber un backup previo. **El repositorio probó `8.4.13` desde volúmenes vacíos y con restore, no una actualización in-place de datos persistidos.**
5. Verificar `/__gateway/health`, el humo (`infra/validation/smoke-production.sh`, 181 comprobaciones contra el runtime local de esta rama), un login real de administrador y las cabeceras de la tabla de abajo.

### Rollback a `v0.9.2`

1. Hacer checkout del tag `v0.9.2` y restaurar en el override los digests de `v0.9.2`.
2. Recrear `api`, `gateway` y `web`.

Sin restore de base de datos: `v1.0.0` no cambia el esquema. Si en el upgrade se recreó `mysql` con `8.4.13`, volver a `8.4.11` con datos ya abiertos por `8.4.13` es una decisión aparte de operaciones, no forma parte del rollback de aplicación y el repositorio no lo probó (el camino seguro ante un problema de datos es restaurar un backup). La media escrita por `v1.0.0` usa el mismo layout. Un rollback de aplicación no implica rollback de datos (ver "Contrato de rollback").

### Cabeceras y HSTS (responsabilidades)

- **Repositorio (gateway y runtime web):** las cabeceras base y las CSP descritas arriba; ninguna se emite dos veces.
- **Operaciones (borde):** `Strict-Transport-Security` en Cloudflare y/o el Caddy global (recomendación de la sección "Cabeceras de seguridad y HSTS"), y comprobar que ninguna cabecera salga duplicada entre el borde y el gateway.
- **Verificación previa al go-live (obligatoria):** la checklist "IP real del cliente" de este documento, porque el límite es 300/min por IP.

### Comando de rotación de contraseña de administrador

`php artisan portfolio:reset-admin-password <email>` ejecutado dentro del contenedor `api` con un TTY real (`docker compose ... exec -it -u www-data api php artisan portfolio:reset-admin-password <email>`; sin TTY el comando se niega y no cambia nada). Pide la contraseña nueva (y su confirmación) de forma interactiva y oculta, aplica la política (mínimo 12 caracteres, máximo 72 bytes, distinta del correo), invalida las sesiones de ese administrador y no imprime ni registra secretos. Debe usarse para rotar la credencial inicial del administrador del entorno publicado (Fase 12).

### Backup y restore

`infra/backup/backup.sh` y `infra/backup/restore.sh` están descritos en "Procedimiento de backup y restore de datos de aplicación" y verificados en `docs/testing/V1_BACKUP_RESTORE.md` (54 PASS / 0 FAIL en proyectos desechables; 55/0 en la verificación de la release candidate). Solo aceptan proyectos `portfolio-v1-*` salvo que operaciones fije deliberadamente `PORTFOLIO_BACKUP_ALLOW_ANY_PROJECT=1`; la agenda, la retención, la copia externa y el restore real son de operaciones.

### Umami y Search Console

- **Umami.** El portfolio no incluye el servicio Umami: solo el contrato del tracker (`docs/runbooks/UMAMI.md`) y las variables `UMAMI_TRACKER_URL`/`UMAMI_WEBSITE_ID`. El servicio y su runbook operativo viven en un repositorio privado de infraestructura (`Gonzalez-Luciano/luciano-vps-infra`). Hostname previsto: `analytics.lucianogonzalez.dev`. Sin ambas variables válidas la analítica queda OFF sin afectar el sitio. La activación y la ingestión real en producción son de operaciones (Fase 12); Luciano verificó el contrato localmente (`docs/testing/V1_UMAMI_LOCAL.md`).
- **Search Console.** La preparación del repositorio está lista (`docs/runbooks/SEARCH_CONSOLE.md`, `docs/testing/V1_INDEXATION.md`). La verificación externa de Google **la hace Luciano después del deployment** de `v1.0.0` (decisión del 2026-12-11); el DNS TXT lo gestiona el flujo existente de DNS/Cloudflare, no este repositorio.

### Limitaciones conocidas de la release

- No se ejecutó un escaneo de vulnerabilidades a nivel de sistema operativo de las imágenes base (por ejemplo los paquetes Debian de la imagen de PHP): el criterio de aceptación se cumplió a nivel de parche upstream (PHP 8.5.13, Caddy 2.11.9, MySQL 8.4.13, Node 24.23.0) y de dependencias (Composer y pnpm sin advisorías).
- Fase 10: sin pruebas en Safari, iPhone ni Chrome Android reales; Firefox y WebKit se prueban solo localmente; Larastan está en nivel 1; el contraste de píxeles de la escena no se verifica en CI (ver `docs/testing/V1_ERROR_REPORT.md`).
- Los hallazgos `OPTIONAL` de la revisión de seguridad (O1 a O12) y los defectos menores diferidos están listados en `docs/testing/V1_ERROR_REPORT.md`; ninguno es un BLOCKER.
- La implementación correcta de WebCodecs se difiere a `v1.0.1`.

## Handoff operativo de `v0.9.2`

Release de mantenimiento, hotfix productivo y seguridad. Todo lo que operaciones
necesita para desplegarla. Ningún valor real de secreto aparece aquí. El
repositorio no ejecuta nada de esto: lo realiza `vps_ops_claude`, de forma
manual, desde su propio contexto operativo.

### Identidad de la release

- Tag: `v0.9.2`.
- Commit: `bca7fb296e13219f40c2c73392e970e2f1101641` (merge commit del PR #1 en `main`).
- GitHub Release: https://github.com/Gonzalez-Luciano/portfolio-luciano/releases/tag/v0.9.2
- Imágenes (los tags `v0.9.2` y `sha-bca7fb296e13219f40c2c73392e970e2f1101641` resuelven al mismo digest; desplegar por digest):

```text
ghcr.io/gonzalez-luciano/portfolio-web     @ sha256:5c42e37bfa70fa2fe331a2488e04870d820d66a929523fba18697b4b73a826ec
ghcr.io/gonzalez-luciano/portfolio-api     @ sha256:003328d0a31d581a58d5fb76cce3e5a18f136202923c99835ad28996073ad5a5
ghcr.io/gonzalez-luciano/portfolio-gateway @ sha256:1c15da8f1a3d8bd4b3a398840f0d50263a402030c0a54afa3206d16714d1c576
```

### Cambios

- Gateway: `livewire.min.js` se enruta al backend en `Caddyfile.production` y `Caddyfile`; el override temporal de operaciones deja de ser necesario.
- Ownership de media: el import inicial se niega a correr salvo como `www-data` dueño de ambas raíces de media; los comandos se ejecutan con `-u www-data`.
- Errores editoriales: los errores de dominio de las operaciones de assets se propagan y Filament los muestra de forma segura (mensaje genérico para fallos internos).
- PHP actualizado a `8.5.12` en ambos Dockerfiles de la API (CVE-2026-109618 y CVE-2026-109619).
- Composer: `symfony/http-foundation` `8.1.4` -> `8.1.9` (CVE-2026-108082), sin otros cambios en el lock.

### Esquema

Sin cambios. No hay migraciones nuevas; la última migración sigue siendo `2026_09_15_000005_add_location_to_profiles`. Sin cambios de contenido ni de frontend.

### Primer deployment (volúmenes vacíos)

Seguir la [Secuencia de primer deployment](#secuencia-de-primer-deployment) de este documento. Todos los comandos se ejecutan con `-u www-data` (con `-T`, salvo el bootstrap interactivo del administrador).

### Upgrade `v0.9.1` -> `v0.9.2` (producción existente)

> **Prohibido en este upgrade:** `php artisan migrate` (v0.9.2 no agrega migraciones), `portfolio:import-initial-content`, `PhaseSixDraftContentSeeder` (ni ningún seeder), `portfolio:bootstrap-admin`; borrar la base; recrear MySQL (`mysql:8.4.11` se mantiene); recrear, borrar o resetear `mysql_data`, `api_private_media` o `api_public_media`.

Ejecutado por operaciones, fuera del repositorio:

1. Respaldar `mysql_data`, `api_private_media`, `api_public_media` y el override actual, incluido `/srv/ops/portfolio/gateway.Caddyfile`.
2. Hacer checkout del tag `v0.9.2` y fijar en el override los tres digests de `v0.9.2`.
3. Quitar **solo** el bind mount temporal `/srv/ops/portfolio/gateway.Caddyfile:/etc/caddy/Caddyfile:ro`, después de respaldarlo. El resto del override se conserva.
4. Descargar y recrear únicamente `api`, `gateway` y `web`; MySQL no se recrea:

   ```bash
   docker compose -f compose.production.yaml -f /srv/ops/portfolio/compose.vps.yaml pull api gateway web
   docker compose -f compose.production.yaml -f /srv/ops/portfolio/compose.vps.yaml up -d --no-build --wait --no-deps api gateway web
   ```

5. Verificar `/__gateway/health`, que `/admin/login` carga `livewire.min.js` con `200`, un login real de administrador y el smoke.

### Rollback a `v0.9.1`

1. Hacer checkout del tag `v0.9.1`.
2. Restaurar en el override los digests de `v0.9.1`.
3. Restaurar el bind mount temporal del gateway (`/srv/ops/portfolio/gateway.Caddyfile:/etc/caddy/Caddyfile:ro`): el gateway de `v0.9.1` todavía no tiene el fix.
4. Recrear `api` y `gateway` (y `web` si su digest cambió).

Sin restore de base de datos y sin cambios de volúmenes: `v0.9.2` no cambia el esquema ni el formato de datos. La media escrita por `v0.9.2` usa el mismo layout y sigue siendo legible por `v0.9.1`.

### Seguridad de dependencias

PHP `8.5.12` corrige CVE-2026-109618 y CVE-2026-109619 (ejecución remota de código, críticas) y las correcciones de seguridad de 8.5.9 a 8.5.11. `composer audit` sobre el lock de `v0.9.1`:

| Paquete (lock previo) | Advisory | Severidad | Decisión |
|---|---|---|---|
| `symfony/http-foundation` 8.1.4 | CVE-2026-108082, ReDoS en `HeaderUtils::split()` vía el header `Cache-Control` | — | **Corregido en `v0.9.2`** (8.1.9). Alcanzable públicamente sin autenticación. |
| `laravel/framework` 13.25.0 | CVE-2026-102279, XSS en la página de debug | baja | Fase 9. Inalcanzable en producción: `APP_DEBUG=false` está forzado por Compose y el entrypoint. Requiere actualizar el minor del framework. |
| `filament/filament` 5.7.6 | CVE-2026-104181, gestión de MFA sin reautenticación | media | Fase 9. MFA no está configurado. Requiere actualizar Filament. |
| `league/commonmark` 2.10.0 | GHSA-3q6v-r5mr-hxv8, DoS cuadrático en la extensión de tablas GFM | alta | Fase 9. Ningún código de la aplicación renderiza Markdown ni recibe entrada pública hacia él. |
| `league/commonmark` 2.10.0 | Bypass de DisallowedRawHtml | media | Fase 9, mismo razonamiento. |
| `league/flysystem` 3.35.2 | CVE-2026-102601, UTF-8 malformado evade el chequeo de caracteres de control | baja | Fase 9. Todas las rutas almacenadas son nombres UUID generados; la entrada del usuario no llega a Flysystem. |

### Verificación local del runtime productivo `v0.9.2`

Verificación local previa a la publicación, sobre imágenes construidas localmente. La verificación sobre las imágenes publicadas figura en la sección siguiente.

Ejecutada con un proyecto Compose aislado y descartable (`portfolio-v092-verify`) sobre `127.0.0.1:28000`, desde volúmenes vacíos, sin override y sin tocar el stack de desarrollo. Los secretos fueron valores aleatorios descartables que no se registran.

| Comprobación | Resultado |
|---|---|
| Build de las tres imágenes propias y arranque con `--wait` | PASS, 4 servicios healthy |
| `php artisan migrate --force` (como `www-data`) desde base fresca | PASS, 15 migraciones |
| PHP en la imagen productiva | `8.5.12` (NTS, OPcache 8.5.12) |
| Módulos PHP | `bcmath`, `intl`, `mbstring`, `pdo_mysql`, `zip`, `sodium`, `openssl`, `fileinfo`, `tokenizer`, `ctype`, `dom` presentes |
| `composer check-platform-reqs` | PASS en el stage `vendor` del build (sin cache); la imagen no incluye binario de Composer |
| `symfony/http-foundation` en la imagen | `8.1.9.0` |
| `portfolio:import-initial-content` como root | rechazada con el mensaje de guarda, exit `1`, 0 archivos de media creados |
| `portfolio:import-initial-content` como `www-data` | PASS, exit `0` |
| Ownership de `storage/app/private/{profiles,cv}` | `www-data:www-data`, `700` |
| Archivos world-writable bajo `storage/app` | `0` |
| Operaciones de runtime como `www-data` (crear, reemplazar, publicar copia pública, retirar, eliminar icono; reemplazar CV) | 6/6 `ok` |
| `technologies`, `livewire-tmp` tras las operaciones | `www-data:www-data`, sin bits world-writable (la subida real de Livewire se cubre con los tests de upload de Filament) |
| Gateway: bind mounts / matcher `livewire(?:\.min)?\.js` horneado | `[]` / presente |
| Smoke `infra/validation/smoke-production.sh` contra las imágenes construidas | 53/53 PASS, 0 FAIL |
| `livewire.min.js?id=…` por el gateway nuevo | `200` `application/javascript` |
| `livewire.min.js?id=…` por el gateway de `v0.9.1` (mismo proyecto) | `404`; el smoke da 52 PASS / 1 FAIL |
| `POST /livewire-<hash>/update` y `/upload-file` sin sesión | `419`, respondidos por Laravel (evidencia esperada) |
| Login real en `/admin/login` (navegador, usuario descartable) | `livewire.min.js` `200`, `POST /livewire-<hash>/update` `200`, dashboard cargado |

### Verificación de la release publicada `v0.9.2`

Ejecutada localmente con un proyecto Compose aislado y descartable (`portfolio-v092-release`) sobre `127.0.0.1:28000`, con las imágenes descargadas **por digest**, sin archivo override y desde volúmenes vacíos. El proyecto se desmontó con sus volúmenes. No se tocó el VPS.

| Comprobación | Resultado |
|---|---|
| CI en `main` (`bca7fb2`) | success |
| Workflow de release (tag `v0.9.2`) | success |
| GitHub Release | publicada: https://github.com/Gonzalez-Luciano/portfolio-luciano/releases/tag/v0.9.2 |
| Digests `v0.9.2` vs `sha-bca7fb296e13219f40c2c73392e970e2f1101641` | idénticos en las tres imágenes (ver identidad de la release) |
| Labels OCI (las tres imágenes) | `org.opencontainers.image.version=v0.9.2`, `org.opencontainers.image.revision=bca7fb296e13219f40c2c73392e970e2f1101641` |
| Arranque por digest con `--wait` | PASS, 4 servicios healthy |
| `php artisan migrate --force` desde volúmenes vacíos | PASS |
| PHP en la imagen `api` publicada | `8.5.12` |
| Smoke `infra/validation/smoke-production.sh` | 53 PASS / 0 FAIL |
| `/livewire-<hash>/livewire.min.js` | `200` `application/javascript` |
| `POST /livewire-<hash>/update` y `/upload-file` sin sesión | `419`, respondidos por Laravel |
| Mounts del contenedor gateway | `[]` (sin Caddyfile externo) |
| Schema | hasta `2026_09_15_000005_add_location_to_profiles` (sin cambios desde `v0.9.0`) |

## Handoff operativo de `v0.9.1`

Todo lo que operaciones necesita para desplegar esta release exacta. Ningún
valor real de secreto aparece aquí; solo nombres de variables.

### Identidad de la release

```text
Repositorio: https://github.com/Gonzalez-Luciano/portfolio-luciano
Tag:         v0.9.1
Commit:      ce2afd46d96939e2e9e11b3e57f378f487e75021
Compose:     compose.production.yaml (del checkout de ese tag)
Hostname público esperado: lucianogonzalez.dev
Entrypoint del proyecto:   127.0.0.1:8000
```

### Imágenes a desplegar

Desplegar por digest. El tag se incluye para lectura humana; `latest` existe
solo por comodidad y no debe usarse en producción. Las imágenes se publican
para `linux/amd64`.

> **`compose.production.yaml` conserva secciones `build:`** para poder verificar
> el runtime localmente. En el VPS eso significa que un `up` a secas podría
> construir en vez de descargar. El deployment debe ser explícito:
>
> ```bash
> docker compose -f compose.production.yaml pull
> docker compose -f compose.production.yaml up -d --no-build --wait
> ```
>
> `--no-build` falla de forma ruidosa si falta una imagen, en lugar de sustituir
> silenciosamente el digest publicado por una build local.

```text
ghcr.io/gonzalez-luciano/portfolio-web:v0.9.1      @ sha256:209cc5ff75b335ef81ec05b8ab0e25680710b982b2deab20b6310e976eb70d75
ghcr.io/gonzalez-luciano/portfolio-api:v0.9.1      @ sha256:d3f2731cb4f18e50b9d0c8dee4cc62ad5b039c125ab5e3ef7da85eb686d94c49
ghcr.io/gonzalez-luciano/portfolio-gateway:v0.9.1  @ sha256:2e66e886ebc54ea0b566faedbadb39ab4da34aff3c498262e91a6e92296f0efa
mysql:8.4.11                                       (imagen oficial fijada)
```

### Variables requeridas por el runtime

Nombres solamente. Los valores los crea y custodia operaciones.

**Obligatorias (el stack no arranca sin ellas):**

| Variable | Secreto | Notas |
|---|---|---|
| `APP_URL` | no | `https://lucianogonzalez.dev` |
| `APP_KEY` | **sí** | `php artisan key:generate --show`, una vez por entorno |
| `MYSQL_DATABASE` | no | |
| `MYSQL_USER` | no | |
| `MYSQL_PASSWORD` | **sí** | |
| `MYSQL_ROOT_PASSWORD` | **sí** | |

**Opcionales (tienen default en el Compose):**

| Variable | Default | Notas |
|---|---|---|
| `GATEWAY_HOST` | `127.0.0.1` | no cambiar a `0.0.0.0` en un host público |
| `GATEWAY_PORT` | `8000` | contrato con el Caddy global |
| `LOG_LEVEL` | `warning` | |
| `TRUSTED_PROXIES` | rangos privados | |
| `WEB_IMAGE` / `API_IMAGE` / `GATEWAY_IMAGE` | `:local` | fijar al digest de la release |
| `UMAMI_TRACKER_URL` | vacío | público, no secreto |
| `UMAMI_WEBSITE_ID` | vacío | público, no secreto |

`APP_ENV=production` y `APP_DEBUG=false` están fijados en el Compose y no son
configurables desde el entorno.

### Qué debe aportar el override del VPS

El override de operaciones (fuera de este repositorio) aporta únicamente:

- los valores reales de las variables anteriores, desde el mecanismo de
  secretos del host;
- las referencias de imagen fijadas por digest;
- cualquier ajuste de logging, límites o restart propio del host.

No debe redefinir rutas, redes, volúmenes ni el binding del gateway salvo
decisión documentada.

### Volúmenes persistentes

| Volumen | Contenido | Backup |
|---|---|---|
| `mysql_data` | base del portfolio | **obligatorio** |
| `api_private_media` | originales privados: foto, imágenes, íconos y **todos los PDF de CV** | **obligatorio**; sin esto el asset se pierde |
| `api_public_media` | copias públicas verificadas | recomendado; regenerable al republicar |

### Secuencia de primer deployment

Ejecutada por el operador, en este orden, después de levantar el stack:

```bash
# 1. Migraciones sobre base vacía.
docker compose -f compose.production.yaml exec -T -u www-data api php artisan migrate --force

# 2. Import inicial guardado de contenido. Un solo uso: rechaza cualquier
#    ejecución posterior. Crea todo como borrador, oculto y no publicado.
docker compose -f compose.production.yaml exec -T -u www-data api php artisan portfolio:import-initial-content

# 3. Primer administrador. Interactivo por diseño: requiere un TTY real.
#    Pide nombre, email y contraseña (mínimo 12 caracteres) con confirmación.
docker compose -f compose.production.yaml exec -u www-data api php artisan portfolio:bootstrap-admin
```

> **Ejecutar siempre como `www-data` (`-u www-data`).** `docker compose exec` corre como root por defecto. El disco `local` crea los directorios privados con modo `0700` y como dueño al proceso que los crea, así que la media creada por root queda inutilizable para Apache/PHP (`www-data`). `portfolio:import-initial-content` se niega a ejecutarse si no corre como `www-data` y dueño de ambas raíces de media. Para un stack ya afectado, la recuperación no destructiva es reiniciar el contenedor `api` (el entrypoint reaplica `chown -R www-data:www-data storage`). Nunca usar `chmod 777`.

**Rotación de credenciales y política de contraseña.** Las credenciales iniciales deben rotarse tras el primer ingreso con un comando interactivo (requiere TTY, por eso `-it`; se niega a correr sin TTY y nunca lee la contraseña de argumentos, opciones ni entorno):

```bash
docker compose -f compose.production.yaml exec -it -u www-data api php artisan portfolio:reset-admin-password <email>
```

Pide la nueva contraseña oculta y su confirmación, solo actúa sobre un usuario existente con `is_admin`, rota el `remember_token` e invalida todas las sesiones de ese usuario (tabla `sessions`). Un email desconocido o de un usuario no administrador responde con el mismo mensaje genérico y no cambia nada. La política de contraseña (bootstrap y rotación) es solo de longitud: mínimo 12 caracteres, máximo 72 bytes (límite de bcrypt; los caracteres multibyte cuentan por bytes) y distinta del email; no hay reglas de composición.

Después de esto el contenido sigue **sin publicar**: un humano revisa y publica
desde Filament en `/admin`. Hasta entonces los endpoints públicos localizados
responden `404` con el envelope documentado, que es el comportamiento correcto
de un sitio sin contenido publicado.

### Health checks

| Servicio | Check |
|---|---|
| gateway | `GET /__gateway/health` -> `200 ok` |
| web | `GET :8080/__web/health` -> `200 ok` (interno) |
| api | `GET /up` -> `200` |
| mysql | `mysqladmin ping` (interno) |

### Smoke posterior al deployment

Operaciones ejecuta el mismo script del repositorio contra el origen público:

```bash
infra/validation/smoke-production.sh https://lucianogonzalez.dev
```

Es de solo lectura: no escribe contenido, no muta la base y no requiere
credenciales.

### Qué nunca se expone

- MySQL: sin puerto publicado, solo en la red `data`.
- `web` y `api`: sin puertos publicados, solo alcanzables por el gateway.
- El gateway publica exclusivamente `127.0.0.1:8000`.
- `/admin` exige autenticación y responde `X-Robots-Tag: noindex, nofollow`.

### Activación posterior de analítica

Cuando operaciones tenga el Website ID y la URL del tracker de su instancia
Umami independiente, basta con fijar `UMAMI_TRACKER_URL` y `UMAMI_WEBSITE_ID` y
reiniciar el contenedor `web`. **No se reconstruye la imagen, no cambia el
digest y no se crea otra release.** Si falta cualquiera de los dos valores, o
son inválidos, la analítica queda OFF y `/runtime-config.json` responde `200` con
el cuerpo `{}` (no `404`); en ambos estados el header es `Cache-Control: no-store`.
Contrato completo con el proveedor (atributos del tracker, eventos, CSP, pruebas): `docs/runbooks/UMAMI.md`. El servicio Umami no forma parte de este repositorio ni de `compose.production.yaml`.
Con la analítica apagada, el contenedor `web` también debe poder escribir `/srv/www/runtime-config.json`: no usar `read_only` ni un usuario no root sin una ruta escribible, o el entrypoint falla y el contenedor entra en bucle de reinicio.

### Limitaciones conocidas de esta release

- **Imagen social: DEFERRED.** `web/public/social/luciano-gonzalez-social.jpg`
  (1200x630) todavía no existe. El build detecta su ausencia y **no** emite
  `og:image` ni `twitter:image`, así que no hay ninguna referencia rota; los
  enlaces compartidos muestran título y descripción sin imagen. Se integrará en
  una release posterior a `v0.9.0` y anterior a `v1.0.0`.
- **Fase 9 (seguridad y endurecimiento) OPEN.** Rate limiting, CORS por dominio
  y protección de rutas administrativas ya existen; cabeceras de seguridad,
  auditoría de dependencias, política de rotación de credenciales y el
  procedimiento probado de backup/restore siguen pendientes.
- **Fase 10 (QA integral) OPEN.** No se ejecutó la matriz completa de pruebas
  E2E, accesibilidad manual ni navegadores.
- **Revisión de indexación pendiente.** Search Console se trabaja en Fase 12.

## Handoff de release

Fase 11 termina con un handoff equivalente a:

```text
Release: vX.Y.Z
Commit: <sha>

CI: PASS
Runtime productivo local: PASS
Smoke local: PASS

GHCR:
- <imagen A> @ sha256:...
- <imagen B> @ sha256:...
- <imagen C> @ sha256:...

Handoff: listo
Working tree: clean

DEPLOYMENT AL VPS: NO EJECUTADO
```

Después: **STOP**.

## Checklist de lanzamiento obligatoria: IP real del cliente

Esta verificación es **obligatoria y bloqueante**: debe pasar antes del go-live. La ejecuta operaciones desde su contexto; el repositorio no accede al VPS.

Contexto: `public-api` limita a **300 peticiones/min por IP** y `cv-download` a **30/min por IP** (`api/app/Providers/AppServiceProvider.php`), usando `$request->ip()`. Si Laravel ve la IP del edge de Cloudflare o la del gateway, visitantes distintos comparten un mismo cupo y el 429 (`rate_limited`) aparece antes de lo previsto.

Cómo se configuran los trusted proxies: ya implementado en `api/bootstrap/app.php` (`TRUSTED_PROXIES`, ver la nota "IP del cliente y rate limiting" de la sección de decisiones de Fase 11 y `infra/caddy/Caddyfile.production:5`, `trusted_proxies static private_ranges` del gateway). Lo que debe aportar operaciones en el Caddy global (rangos de Cloudflare en sus `trusted_proxies` y reenvío de la IP real) está descrito en esa nota; no se repite aquí.

Verificación previa al go-live (checklist):

- [ ] Desde dos clientes con IP pública distinta (por ejemplo, una conexión de red fija y una de datos móviles), hacer una petición a `https://lucianogonzalez.dev/api/v1` y confirmar, con un diagnóstico temporal de operaciones (p. ej. un log del Caddy global con la IP de cliente y la cabecera `X-Forwarded-For` recibida por el gateway), que cada cliente llega con **su propia IP** y no con la de Cloudflare ni la del gateway.
- [ ] Confirmar que los dos clientes **no comparten contador**: la cabecera `X-RateLimit-Remaining` de uno no disminuye por las peticiones del otro (comando, ejecutado por operaciones en cada cliente: `curl -sI https://lucianogonzalez.dev/api/v1 | grep -i x-ratelimit-remaining`).
- [ ] Confirmar que una cabecera `X-Forwarded-For` falsificada por el cliente no cambia la IP vista por Laravel.
- [ ] Si alguna comprobación falla, **no lanzar**: ajustar los `trusted_proxies` del Caddy global (operaciones) y repetir.

Cobertura automatizada en el repositorio (aislamiento por IP, 429 en la petición 301 y el envelope `rate_limited`): `ApiVersionTest`, `PublicApiRateLimitKeyingTest`, `TrustedProxyTest`.

## Deployment posterior (fuera del repositorio)

Contrato esperado; ningún agente del repositorio lo ejecuta. Lo realiza `vps_ops_claude`, manual/asistido, desde su propio contexto operativo:

```text
release ya creada
  -> operador entra al VPS
  -> preflight
  -> backup si corresponde
  -> checkout exacto del tag de release en /srv/apps/portfolio
  -> compose.production.yaml + override /srv/ops/portfolio/compose.vps.yaml
  -> pull de imágenes/digests exactos
  -> migraciones
  -> arranque
  -> health
  -> smoke
  -> verificación pública
  -> cierre del deployment
```

Fase 11 documenta qué valores espera el runtime productivo desde el entorno o el override (secretos, referencias de imagen y demás parámetros); el contenido real del override lo crea operaciones y nunca se versiona aquí.

No se despliega desde un working tree sin versionar ni desde una imagen construida manualmente sin referencia a una release o commit conocido.

## Activación operativa posterior de Umami y Search Console (Fase 12 — pendiente)

La Fase 12 comienza únicamente desde una release de Fase 11 ya existente. El
deployment del portfolio y la activación de Umami los realiza
`vps_ops_claude` desde el contexto operativo; no los ejecuta este repositorio
ni GitHub Actions.

El handoff para operaciones debe requerir, sin implementar aquí, una instancia
Umami independiente con imagen oficial deliberadamente fijada, PostgreSQL
`12.14` o superior, persistencia y backups separados del portfolio. Operaciones
es dueña de `DATABASE_URL`, `APP_SECRET`, la rotación de la credencial inicial
del administrador, hostname/TLS, logging, retención, actualizaciones y health.
Después de crear el sitio `lucianogonzalez.dev` en Umami, entrega el Website ID
y la URL del tracker para que el runtime de la misma release se reconfigure sin
reconstruir su imagen ni cambiar su digest.

La activación se acepta con ingestión real: pageviews de `/` y `/en` sin
variantes de query/hash ni duplicados, y los cuatro eventos aprobados sin
propiedades. Fase 8 no agregó ni contactó un servidor Umami, por lo que sus
pruebas no certifican ingestión real.

Después del deployment, el checklist de Search Console se limita a verificar
el dominio, enviar el sitemap, inspeccionar URLs y observar la indexación. Los
tokens, cambios DNS y el envío real permanecen fuera de Fase 8 y del repositorio.

El procedimiento completo está en `docs/runbooks/SEARCH_CONSOLE.md`; la preparación local del repositorio (grupo de indexación del smoke) está registrada en `docs/testing/V1_INDEXATION.md`. Ninguno afirma indexación. Luciano difirió la verificación externa a después del deployment de `v1.0.0` (2026-12-11).

**Actualización v1.0.0 (Umami).** El servicio Umami y su runbook operativo se mantienen en el repositorio privado `Gonzalez-Luciano/luciano-vps-infra`, no en este; el portfolio conserva únicamente el contrato del tracker (`docs/runbooks/UMAMI.md`). Hostname previsto del proveedor: `analytics.lucianogonzalez.dev`. Los requisitos de arriba (imagen fijada, PostgreSQL, secretos y backups separados) siguen siendo responsabilidad de operaciones.

## Contrato de rollback

- **Identificar la versión anterior:** tags y GitHub Releases del repositorio, más el registro de releases de este documento.
- **Imágenes por release:** cada release registra sus imágenes y digests exactos.
- **Volver atrás:** checkout del tag anterior y redeploy con los digests de esa release. Un rollback no reconstruye código.
- **Base de datos:** un rollback de aplicación **no** implica rollback de base de datos ni de los volúmenes de media. Revertir datos es una operación separada de restore.
- **Migraciones:** las migraciones destructivas requieren análisis independiente antes de cualquier rollback; las futuras migraciones deben considerar compatibilidad con la release anterior, y cada release registra qué schema incluye.
- **Ejecución:** el rollback real lo ejecuta `vps_ops_claude`; el repositorio solo entrega este contrato y las advertencias de aplicación (ver "Advertencias de rollback (Fase 4)").

## Supuestos que el repositorio no conoce

Hechos conocidos de la topología (ver `docs/SERVER_ARCHITECTURE.md`): VPS Linux OVHcloud multiproyecto, Cloudflare DNS proxied con SSL/TLS `Full (strict)`, Caddy global en `:80`/`:443`, UFW restringido a rangos de Cloudflare, layout `/srv/apps`, `/srv/ops`, `/srv/ingress`, `/srv/backups` y reserva de `127.0.0.1:8000`.

El repositorio no adivina, y pertenecen a operaciones:

- distribución o versión de Linux;
- CPU, RAM o capacidad efectiva;
- discos, filesystem o ubicación de Docker data root;
- rutas físicas finales de volúmenes;
- contenido de `/srv/ops` y `/srv/ingress`;
- mecanismo de certificado de origen del Caddy global;
- política real de monitoreo y backups;
- otros proyectos, puertos o restricciones presentes en el host.

## Definition of done del handoff (Fase 11)

- [x] El runtime productivo fue levantado y verificado localmente desde una base fresca.
- [x] Servicios, redes, puertos internos y entrypoint están documentados.
- [x] Variables y secretos requeridos tienen owner y ejemplo sin valores reales.
- [x] Persistencia, migraciones, import inicial y bootstrap están documentados.
- [x] Build, tests, health checks y smoke local son reproducibles.
- [x] MySQL y servicios internos no se exponen públicamente.
- [x] La frontera con el Caddy global, Cloudflare y el VPS está explícita.
- [x] Release, commit, imágenes y digests están registrados.
- [x] El contrato de rollback está documentado.
- [x] Los datos relevantes para backup están identificados.
- [x] La release puede entregarse a `vps_ops_claude` sin reconstruir código ni duplicar su checklist operacional.
- [x] El documento no afirma que el portfolio ya fue desplegado.

## Verificación de la release publicada (2026-09-22)

Las imágenes publicadas se descargaron desde GHCR **por digest** y se
ejecutaron con la misma secuencia que operaciones usará en el VPS
(`docker compose pull` seguido de `up -d --no-build --wait`), sobre un proyecto
Compose aislado y volúmenes vacíos.

| Comprobación | Resultado |
|---|---|
| `docker compose pull` de los tres digests | PASS |
| Arranque con `--no-build --wait` (health de los 4 servicios) | PASS |
| `php artisan migrate --force` desde base fresca | PASS |
| Smoke `infra/validation/smoke-production.sh` | 40/40 PASS |
| Solo el gateway publica puerto, sobre loopback | PASS |
| Trazabilidad de cada imagen al commit del tag | PASS |

Cada imagen lleva las etiquetas OCI `org.opencontainers.image.version=v0.9.0` y
`org.opencontainers.image.revision=ac3ae1a5dba4a2dc37fcb589ff2c6301a287c6e0`,
de modo que un operador puede confirmar desde el registry que el artefacto
corresponde exactamente al commit etiquetado, sin reconstruir nada.

Las imágenes están publicadas para `linux/amd64`.

## Verificación de la release publicada `v0.9.1` (2026-09-22)

Misma secuencia que para `v0.9.0`: las tres imágenes publicadas se descargaron
desde GHCR **por digest** y se ejecutaron con `docker compose pull` seguido de
`up -d --no-build --wait`, en un proyecto Compose aislado sobre
`127.0.0.1:28000`, con volúmenes vacíos y un env descartable.

| Comprobación | Resultado |
|---|---|
| CI de `main` en `ce2afd4` (4 jobs) antes de etiquetar | PASS |
| `docker compose pull` de los tres digests | PASS |
| Arranque con `--no-build --wait` (health de los 4 servicios) | PASS |
| `php artisan migrate --force` desde base fresca | PASS |
| Smoke `infra/validation/smoke-production.sh` | 40/40 PASS |
| `/media/scroll/ink-tree-network-v4.mp4` y `-v4-poster.webp` | `200` (2,328,248 y 14,012 bytes) |
| `/media/scroll/ink-tree-network-v3*` | `404` (ya no se sirve) |
| Solo el gateway publica puerto, sobre loopback | PASS |
| Etiquetas OCI `version=v0.9.1` y `revision=ce2afd46d96939e2e9e11b3e57f378f487e75021` en las tres imágenes | PASS |
| Digest del tag de versión = digest del tag `sha-ce2afd46d96939e2e9e11b3e57f378f487e75021` | PASS |

> Regla de medios: `/media/*` se sirve con `Cache-Control: public, max-age=86400` y nombres sin hash. Para reemplazar cualquier archivo de `web/public/media` hay que **renombrarlo** (p. ej. `-v4` -> `-v5`) y actualizar sus referencias; nunca sobrescribirlo con el mismo nombre, o los visitantes verían la versión anterior hasta 24 h.

`v0.9.1` no cambia schema, API ni configuración respecto de `v0.9.0`: el cambio
es el video de scroll de la imagen web (ver
`docs/design/phase-6/scroll-video/PROMPTS.md`, sección V4).

