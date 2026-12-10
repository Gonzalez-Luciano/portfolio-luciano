# Prueba local de ingesta de Umami (v1.0.0, Fase D, D2)

Evidencia de que el tracker del portfolio llega a una instancia **desechable** de Umami y que lo registrado coincide con el contrato de la especificación 4.9. Nada de esto toca producción, Cloudflare, DNS ni el dominio real: el navegador de prueba resuelve `lucianogonzalez.dev` y `analytics.lucianogonzalez.dev` a `127.0.0.1` y cualquier otro host es no resoluble.

El arnés vive solo en el directorio ignorado por Git `.superpowers/umami-local/` y **no** se añade a `compose.production.yaml`. Lo único versionado es el spec (`web/e2e/analytics-ingestion.spec.ts`), su configuración (`web/playwright.umami.config.ts`, script `pnpm e2e:umami`) y este documento. El spec no corre en `playwright test` ni en CI (`testIgnore` en `playwright.config.ts` y `UMAMI_E2E=1` obligatorio).

Configuración final del sitio, Goals, Board, Dashboard y preferencias (D4 y D5): `docs/runbooks/UMAMI.md`; investigación de funciones: `docs/testing/V1_UMAMI_FEATURES.md`.

## Imágenes fijadas

| Imagen | Tag | Digest |
|---|---|---|
| Umami | `ghcr.io/umami-software/umami:3.5.1` | `sha256:3a7d6bc4a873db874c0674fd38cddb2507d416dc7beccacd19e2d196d02222a0` |
| PostgreSQL | `postgres:17.12-alpine` | `sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0` |
| Caddy (terminador TLS) | `caddy:2.11.9-alpine` | `sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0` |

`17.12-alpine` es el último parche de la rama 17 publicado en Docker Hub al momento de la prueba (no se usó `postgres:18`).

## Arnés (contenido de los archivos de scratch, sin secretos)

Proyecto `portfolio-v1-umami`. `.env` (no versionado) define `POSTGRES_PASSWORD`, `APP_SECRET` y `TWO_FACTOR_ENCRYPTION_KEY` aleatorios (`openssl rand -hex`).

`compose.yaml`:

```yaml
name: portfolio-v1-umami
services:
  db:
    image: postgres:17.12-alpine
    environment:
      POSTGRES_DB: umami
      POSTGRES_USER: umami
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - umami-db:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U umami -d umami"]
      interval: 5s
      timeout: 5s
      retries: 20
    restart: unless-stopped
  umami:
    image: ghcr.io/umami-software/umami:3.5.1
    depends_on:
      db:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://umami:${POSTGRES_PASSWORD}@db:5432/umami
      APP_SECRET: ${APP_SECRET}
      TWO_FACTOR_ENCRYPTION_KEY: ${TWO_FACTOR_ENCRYPTION_KEY}
      DISABLE_TELEMETRY: "1"
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS http://127.0.0.1:3000/api/heartbeat || exit 1"]
      interval: 5s
      timeout: 5s
      retries: 30
    restart: unless-stopped
  tls:
    image: caddy:2.11.9-alpine
    depends_on:
      - umami
    extra_hosts:
      - "host.docker.internal:host-gateway"
    ports:
      - "127.0.0.1:8443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    restart: unless-stopped
volumes:
  umami-db:
  caddy-data:
```

`Caddyfile` (certificados de una CA interna efímera; no se instala nada en el almacén de confianza del sistema):

```caddyfile
{
	local_certs
	skip_install_trust
}

lucianogonzalez.dev {
	tls internal
	reverse_proxy host.docker.internal:28100
}

analytics.lucianogonzalez.dev {
	tls internal
	reverse_proxy umami:3000
}
```

El portfolio corre como proyecto aislado `portfolio-v1-analytics` desde `compose.production.yaml` en `127.0.0.1:28100` (nunca `8000`), con este env-file desechable (valores aleatorios, no versionado):

```dotenv
GATEWAY_HOST=127.0.0.1
GATEWAY_PORT=28100
APP_URL=https://lucianogonzalez.dev:8443
APP_KEY=base64:<aleatorio>
MYSQL_DATABASE=portfolio
MYSQL_USER=portfolio
MYSQL_PASSWORD=<aleatorio>
MYSQL_ROOT_PASSWORD=<aleatorio>
UMAMI_TRACKER_URL=https://analytics.lucianogonzalez.dev:8443/script.js
UMAMI_WEBSITE_ID=<UUID del sitio desechable>
```

Pasos de arranque:

1. `docker compose -p portfolio-v1-umami --env-file .env -f compose.yaml up -d --wait`.
2. Login por API en `https://analytics.lucianogonzalez.dev:8443/api/auth/login` con `admin`/`umami`. Umami 3.5.x exige cambiar la contraseña (`passwordChangeRequired: true`): `POST /api/me/password` con una contraseña aleatoria, guardada solo en `admin-password.txt`. El `admin/umami` por defecto deja de funcionar (verificado: 401).
3. `POST /api/websites` con `{"name":"lucianogonzalez.dev","domain":"lucianogonzalez.dev"}`; el UUID devuelto es el Website ID (solo en `.env` de scratch).
4. `docker compose -p portfolio-v1-analytics ... up -d --build --wait`, `php artisan migrate --force` en `api`, y `bash infra/validation/seed-synthetic.sh portfolio-v1-analytics` (contenido ficticio: enlaces de CV, GitHub, LinkedIn y correo existen).

Nota de arnés: las variables `UMAMI_*` exportadas en la shell tienen prioridad sobre el env-file en la interpolación de Compose. Para las variantes "analytics OFF" hay que ejecutar Compose sin esas variables en el entorno (`env -u UMAMI_WEBSITE_ID -u UMAMI_TRACKER_URL`); de lo contrario la variante "sin ID" arranca con ID y la prueba falla por un error del arnés, no de la aplicación.

## Navegador de prueba

Chromium de Playwright con:

```text
--host-resolver-rules=MAP lucianogonzalez.dev 127.0.0.1,MAP analytics.lucianogonzalez.dev 127.0.0.1,MAP * ~NOTFOUND,EXCLUDE 127.0.0.1
```

más `ignoreHTTPSErrors: true` solo en ese contexto desechable, contexto nuevo, DNT desactivado, sin editar el archivo hosts. La regla `MAP * ~NOTFOUND` es más estricta que lo pedido: cualquier host distinto de los dos mapeados falla al resolver, así que ninguna petición puede salir a internet. Los destinos reales de GitHub y LinkedIn se interceptan con `route` dentro del navegador (los clics son del UI real, sin quitar atributos). Las peticiones HTTP del lado Node (`APIRequestContext`) **no** usan `--host-resolver-rules` y llegarían al dominio real, por lo que el spec no las usa: todo se pide desde la página.

## Cómo ejecutarlo

```bash
cd web
export UMAMI_E2E=1
export E2E_SITE_URL=https://lucianogonzalez.dev:8443
export UMAMI_WEBSITE_ID=<uuid del sitio desechable>
export UMAMI_DB_CMD='docker compose -p portfolio-v1-umami --env-file <ruta>/.env -f <ruta>/compose.yaml exec -T db psql -U umami -d umami -At -F "|"'
export UMAMI_ADMIN_PASSWORD="$(cat <ruta>/admin-password.txt)"   # opcional: activa las comprobaciones de Realtime / API de Umami (nunca se imprime ni se versiona)
pnpm e2e:umami                               # ingesta con analytics ON (analytics-ingestion + analytics-matrix)
UMAMI_E2E_MODE=off pnpm e2e:umami            # contrato OFF (tras recrear solo `web` sin valores válidos)
```

`pnpm e2e:umami` ejecuta dos specs: `analytics-ingestion.spec.ts` (D2, deltas sobre toda la tabla) y `analytics-matrix.spec.ts` (D3, filas atribuidas a la sesión de Umami propia de la ejecución; ver abajo). Ambos están en `testIgnore` de `playwright.config.ts`, así que `playwright test` y CI no los listan.

El spec lee `website_event` y `event_data` directamente de PostgreSQL y compara el delta exacto de filas tras cada paso (espera el delta y luego una ventana de 2,5 s para probar que no llegan filas extra).

## Contrato de pageviews: esperado vs observado

| Acción | Esperado | Observado |
|---|---|---|
| abrir `/` | +1 pageview `url_path=/` | +1 `/` (hostname `lucianogonzalez.dev`) |
| clic en `EN` (navegación completa) | +1 `/en` | +1 `/en` |
| recargar `/en` | +1 `/en` | +1 `/en` |
| abrir `/es` | 308 a `/`, +1 `/`, sin fila `/es` | 308 verificado en la cadena de redirección; +1 `/`; ninguna fila `/es` |
| abrir `/?utm_source=x` | +1 `/`, sin query almacenada | +1 `/`, `url_query` vacío, columna `utm_source` vacía |
| navegación interna (enlace `#contact` de escritorio y menú móvil con `pushState`) | +0 | +0 |
| abrir `/en#contact` directo | +1 `/en`, sin hash almacenado | +1 `/en`, `url_path` sin `#` |

Eventos (`event_type=2`), cada clic real del UI:

| Evento | Esperado | Observado |
|---|---|---|
| `github-click` | exactamente 1 por clic, 0 `event_data` | 1 fila por clic, `event_data` = 0 |
| `linkedin-click` | idem | 1 fila por clic, `event_data` = 0 |
| `email-click` | idem | 1 fila por clic, `event_data` = 0 |
| `cv-download` (sección de contacto) | idem | 1 fila por clic, `event_data` = 0 |
| `cv-download` (enlace CV de la barra) | idem | 1 fila por clic, `event_data` = 0 |

Otras comprobaciones:

| Comprobación | Esperado | Observado |
|---|---|---|
| `script.js` del tracker | 200 | 200 |
| Errores de consola / violaciones de CSP | 0 | 0 |
| Cookies para ambos hosts (`context.cookies()` y `document.cookie`) | ninguna | ninguna |
| Cuerpos de `/api/send` (16 inspeccionados) | sin correo, sin nombre de archivo del CV, sin query ni hash; sin claves en `data` | cumplido; claves del payload: `data, hostname, language, name, referrer, screen, title, url, website` |
| Nombres de evento distintos en la tabla | solo los 4 fijos | `cv-download, email-click, github-click, linkedin-click` |
| Hosts solicitados por el navegador | solo los dos mapeados (más destinos externos interceptados) | `analytics.lucianogonzalez.dev`, `lucianogonzalez.dev`, `github.com` y `www.linkedin.com` (estos dos respondidos por `route`, nunca salieron) |
| Sesiones en Umami | no se afirma un número | 1 en la tabla `session`; el ID de sesión de Umami es un hash derivado (IP, user agent, sitio, sal), así que lanzamientos distintos de Chromium desde la misma máquina colapsan en una sola sesión |

Deltas observados en la última ejecución (salida literal del spec):

```text
open /: expected 1, observed 1 ["1:/"]
click EN: expected 1, observed 1 ["1:/en"]
refresh /en: expected 1, observed 1 ["1:/en"]
open /es: expected 1, observed 1 ["1:/"]
open /?utm_source=x: expected 1, observed 1 ["1:/"]
  (utm_source column observed: "")
in-page nav (desktop hash link + mobile-menu pushState): expected 0, observed 0
open /en#contact: expected 1, observed 1 ["1:/en"]
open /en (events setup): expected 1, observed 1 ["1:/en"]
click github-click: expected 1, observed 1 ["2:github-click/en"]
reopen /en after github-click: expected 1, observed 1 ["1:/en"]
click linkedin-click: expected 1, observed 1 ["2:linkedin-click/en"]
reopen /en after linkedin-click: expected 1, observed 1 ["1:/en"]
click email-click: expected 1, observed 1 ["2:email-click/en"]
reopen /en after email-click: expected 1, observed 1 ["1:/en"]
click cv-download: expected 1, observed 1 ["2:cv-download/en"]
reopen /en after cv-download: expected 1, observed 1 ["1:/en"]
click nav CV: expected 1, observed 1 ["2:cv-download/en"]
```

Cada ejecución completa del spec ON (4/4) produce exactamente 16 filas (pageviews y eventos) y el spec comprueba ese delta paso a paso; no hubo duplicados ni filas extra dentro de ninguna ejecución, ni hizo falta tocar la integración ni filtrar evidencia.

**Totales en la base desechable (lo que Luciano verá en el panel de Umami):** 92 filas en `website_event` = 5 ejecuciones ON completas × 16 filas + 12 pageviews `/en` adicionales. Esas 12 filas (6 pares, 13:10-13:20 UTC) **no son duplicados de la aplicación**: son cargas de `/en` de las ejecuciones OFF con las variantes "solo URL" e "ID UUID nulo". Por un error del arnés (`UMAMI_WEBSITE_ID` exportado en la shell prevaleció sobre el env-file de Compose, antes de añadir `env -u`) esas dos variantes arrancaron con configuración ON; el tracker se montó y registró la carga, y el spec OFF falló correctamente en ese momento. Tras corregir el arnés, las cinco variantes pasaron con 0 filas nuevas. Estas filas se dejan en la base (no se filtra la evidencia); por eso el panel mostrará más pageviews de `/en` que las 5 ejecuciones limpias. Los eventos personalizados no se ven afectados: 25 (10 `cv-download`, 5 `email-click`, 5 `github-click`, 5 `linkedin-click`).

## Alcance no cubierto

- Firefox **no** se ejecutó: solo Chromium (la evidencia requerida). Firefox no tiene `--host-resolver-rules`.
- La verificación en la interfaz de Umami queda **pendiente de la prueba manual de Luciano**; la evidencia automatizada de D2 es por SQL. (D3 añade evidencia de la propia interfaz y de la API de Umami: ver "Fase D3".)

## Incidente

Durante un borrador temprano del spec OFF se usó una petición del lado Node (`request.get`), que no respeta `--host-resolver-rules`: se hizo un único `GET /runtime-config.json` al dominio real lucianogonzalez.dev (respondió Cloudflare con 522). Se eliminó de inmediato y todas las peticiones salen ahora desde dentro del navegador. No hubo ningún otro contacto con el dominio real.

## Contrato OFF (variantes)

Se recreó solo `web` de `portfolio-v1-analytics` con cada variante y se ejecutó `UMAMI_E2E_MODE=off`. La tabla es el resultado tras corregir el arnés; las variantes "solo URL" e "ID UUID nulo" habían fallado antes por el error descrito arriba:

| Variante | `/runtime-config.json` | Tracker `<script>` | Peticiones a `analytics.lucianogonzalez.dev` | CSP sin el origen | Sitio renderiza | Filas nuevas |
|---|---|---|---|---|---|---|
| ninguna variable | 200 `{}` + `Cache-Control: no-store` | 0 | 0 | sí | sí | 0 |
| solo URL (afectada por el error de arnés en una pasada previa: filas `/en` extra, ver arriba) | idem | 0 | 0 | sí | sí | 0 |
| solo ID | idem | 0 | 0 | sí | sí | 0 |
| ID UUID nulo (idem) | idem | 0 | 0 | sí | sí | 0 |
| URL `javascript:` | idem | 0 | 0 | sí | sí | 0 |

Después se restauró la configuración ON y se ejecutó de nuevo el spec completo (4/4 en verde), por lo que la última ingesta posterior a la restauración existe.

## Hallazgo fuera del alcance de D2

Con el mismo cliente (misma IP) cargando una página en frío se vieron respuestas HTTP 500 intermitentes en `/api/v1/{locale}/site|technologies|projects`. La causa en los logs de `api` es `SQLSTATE[40001] 1213 Deadlock` en `insert ignore into cache` (limitador de peticiones sobre el store `CACHE_STORE=database`): las ~7 peticiones concurrentes de una carga comparten la misma clave del limitador. 20 deadlocks en unas ~15 cargas con una sola IP. La suite de Fase C no lo ve porque aleatoriza `X-Forwarded-For` por prueba. No afecta la ingesta (los eventos se registran igual), pero un visitante real podría ver una región fallida. Se reporta para decisión; no se modificó en D2.

## Ver F-1 y probar a mano

La pila queda levantada para la prueba manual de Luciano:

- Sitio: `https://lucianogonzalez.dev:8443/` (y `/en`).
- Umami: `https://analytics.lucianogonzalez.dev:8443/` (usuario `admin`; la contraseña está solo en `.superpowers/umami-local/admin-password.txt`). En el panel del sitio "lucianogonzalez.dev" se ven los pageviews y los eventos; también permite revisar F-1.

Chrome con perfil desechable (no toca tu Chrome normal ni el sitio real):

```text
"C:\Program Files\Google\Chrome\Application\chrome.exe" --user-data-dir="%TEMP%\portfolio-umami-profile" --host-resolver-rules="MAP lucianogonzalez.dev 127.0.0.1,MAP analytics.lucianogonzalez.dev 127.0.0.1" --ignore-certificate-errors https://lucianogonzalez.dev:8443/
```

Mientras ese Chrome está abierto, los dos nombres solo apuntan a este equipo; al cerrarlo no queda ningún cambio. El desmontaje se hace después de tu aprobación, por nombre exacto de proyecto (`portfolio-v1-umami`, `portfolio-v1-analytics`) y con `down -v`.

## Repetición posterior a la corrección del limitador (2026-12-10)

Tras la corrección del hallazgo de deadlock del limitador (`aadaf34`/`5087184`: store dedicado `CACHE_LIMITER_STORE=limiter`), se recrearon las imágenes y los contenedores de `portfolio-v1-analytics` desde `5087184` con `up -d --build --wait` (sin `down -v`: volúmenes de MySQL y Umami/PostgreSQL intactos, `migrate --force` sin cambios pendientes). `/runtime-config.json` devuelve la configuración ON, la CSP incluye `analytics.lucianogonzalez.dev:8443` y el humo `smoke-production.sh` da 163/163 (frente a 166/166 con analytics OFF: las 3 comprobaciones "frontend csp no third party (analytics off)" se omiten a propósito cuando el runtime está ON).

El spec de ingesta se ejecutó una vez contra la pila reconstruida: 4 pruebas en verde, 1 omitida (el contrato OFF, que requiere `UMAMI_E2E_MODE=off`). Añadió 16 filas, como en cada ejecución ON completa.

**Totales actuales en la base desechable (lo que verá el panel de Umami):** 108 filas en `website_event` = 78 pageviews (`/`: 18, `/en`: 60) + 30 eventos personalizados (12 `cv-download`, 6 `email-click`, 6 `github-click`, 6 `linkedin-click`). Las 12 filas `/en` extra de la sección anterior siguen incluidas.

## Fase D3 (2026-12-10): pageview inicial, matriz, eventos, Realtime, OFF y versión

Pila sin cambios (sin `down -v`, sin borrar datos). Las ejecuciones de D3 usan sesiones propias: el spec `analytics-matrix.spec.ts` usa un user agent de Chrome de escritorio único por ejecución (Umami deriva la sesión de IP + user agent + sitio + sal) y cuenta solo las filas de los `sessionId` que devuelven sus propias respuestas de `/api/send`. Así los datos de pruebas manuales no se mezclan con los conteos. Las sondas puntuales (`probe-initial.mjs`, `probe-dashboard.mjs`, `probe-bfcache.mjs`, `probe-website.mjs`) viven solo en el directorio de scratch ignorado.

### 1. Problema reportado: "no aparece la vista hasta que hago clic en un evento"

**Veredicto: (A), no es un bug de la integración.** El pageview inicial se envía, se acepta y se persiste en el primer acceso. Lo que no se actualiza es la vista **Overview** del panel de Umami, que no se refresca sola. No se cambió código de la aplicación y no se añadió ningún `umami.track()` manual.

**Evidencia 1: los datos de la prueba de Luciano (Edge).** La única sesión `edge-chromium` de la base (creada 15:10:24 UTC) tiene este orden de filas:

| `created_at` (UTC) | Tipo | Nombre | Ruta |
|---|---|---|---|
| 15:10:24.859 | pageview | | `/` |
| 15:18:25.163 | pageview | | `/` |
| 15:18:46.179 | pageview | | `/` |
| 15:20:41.572 | pageview | | `/` |
| 15:20:47.427 | evento | `github-click` | `/` |

El pageview del primer acceso quedó guardado **10 minutos y 23 segundos antes** del primer clic. El panel ya podía mostrarlo; simplemente no volvió a pedir los datos.

**Evidencia 2: primer acceso real con Microsoft Edge 158, perfil nuevo** (`probe-initial.mjs`: `launchPersistentContext` con `channel: 'msedge'` y un directorio de perfil temporal vacío, con ventana). Hay **dos relojes**: la línea `in-page` usa `performance.now()` de la página, relativo al inicio de *esa* navegación; las líneas `+N ms` son tiempo de pared de Node desde el arranque de la sonda, que incluye lanzar Edge (unos 300 ms antes de que empiece la navegación). Por eso el `<script>` aparece en 257 ms (página) y `script.js` en +635 ms (sonda): es el mismo instante medido con dos orígenes distintos.

```text
in-page (performance.now, desde la navegación): readyState loading 53 ms -> interactive 181 ms -> complete 188 ms; <script> del tracker insertado 257 ms (readyState=complete)
+565 ms REQ  GET  lucianogonzalez.dev:8443/runtime-config.json
+593 ms RESP 200 runtime-config.json
+635 ms REQ  GET  analytics.lucianogonzalez.dev:8443/script.js
+674 ms RESP 200 script.js
+677 ms REQ  POST analytics.lucianogonzalez.dev:8443/api/send body={"type":"event","payload":{"website":"<id>","screen":"1280x800","language":"es-419","title":"Luciano González — Backend Engineer | PHP & Laravel","hostname":"lucianogonzalez.dev","url":"https://lucianogonzalez.dev:8443/","referrer":""}}
+787 ms RESP 200 /api/send {"cache":"<token>","sessionId":"53c0…","visitId":"24fa…"}
PostgreSQL: 19:38:13.025 pageview / lucianogonzalez.dev edge-chromium es
```

La carga dinámica del tracker es compatible con el pageview automático. El tracker 3.5.1 (`src/tracker/index.ts`) llama a `init()` al cargar si `document.readyState === 'complete'`; si no, escucha `readystatechange`. `init()` envía el pageview y después instala los hooks de `pushState`/`replaceState`/`popstate` y de clics. Aquí el `<script>` se inserta con el documento ya `complete`, y el pageview sale 3 ms después de que llega `script.js`. La URL enviada no lleva query ni hash (`data-exclude-search`/`data-exclude-hash`). La redirección `/es` → `/` (308 del gateway, antes de cargar el HTML) también da un solo pageview `/`.

**Evidencia 3: el panel no se refresca** (`probe-dashboard.mjs`; panel abierto en Chromium tras el login real del formulario, zona horaria `America/Argentina/Buenos_Aires`; visitante en Edge real con perfil nuevo):

```text
+  1s dashboard GET /stats -> pageviews=85 (ventana "Last 24 hours", endAt=19:59:59.999Z)
+  6s Overview: Visitors 2 | Visits 4 | Views 85
+ 10s primer acceso de Edge terminado; website_event 116 -> 117
+ 90s tras 80 s abierto + volver a la pestaña (focus/visibilitychange): 1 sola petición /stats en total; Overview: Views 85
+ 90s Realtime GET -> totals views=4 visitors=2 (últimos 30 min)
+102s al volver a navegar a Overview: GET /stats -> pageviews=86; Overview: Views 86
```

El motivo está en el código de Umami v3.5.1. El `QueryClient` del panel (`src/app/Providers.tsx`) usa `refetchOnWindowFocus: false` y `staleTime: 60 s`, y las consultas de Overview (`useWebsiteStatsQuery`, `useWebsitePageviewsQuery`, `useWebsiteMetricsQuery`) no tienen `refetchInterval`. Solo Realtime (`useRealtimeQuery`) y el indicador de visitantes activos (`ActiveUsers`) sondean, cada 10 s (`REALTIME_INTERVAL`). Una pestaña de Overview abierta antes de la visita sigue mostrando el número viejo hasta que se recarga, se cambia de vista o de rango, o se pulsa el botón de refrescar. Lo más probable es que Luciano hiciera una de esas cosas después del clic, y entonces aparecieron a la vez la vista (guardada 10 minutos antes) y el evento.

Detalle de rango: "Last 24 hours" (valor por defecto `24hour`) va de `startOfHour(now) − 24 h` a `endOfHour(now)`, en la zona horaria del navegador. El `endAt` queda fijado en la clave de la consulta. Si el panel se carga antes de un cambio de hora, una visita posterior a ese cambio queda fuera de la ventana hasta que se recalcula el rango. Es otra razón para recargar al probar.

Esto encaja con la cronología de Luciano. La última ejecución automática anterior terminó a las **14:51:37 UTC** (sesión `chrome` de D2), y su primer pageview es de las **15:10:24 UTC**. Un Overview cargado entre esas dos horas guarda en la clave de la consulta `endAt = 14:59:59.999` (fin de hora; con UTC−3 las horas coinciden). Así oculta todas sus filas de 15:10–15:20 incluso cuando la consulta se vuelve a pedir tras los 60 s de `staleTime`, hasta que el rango se recalcula: recarga, cambio de vista o de rango, o el botón de refrescar. Esto refuerza el veredicto (A).

**Hipótesis descartadas con evidencia:**

| Hipótesis | Prueba | Resultado |
|---|---|---|
| Do Not Track | Edge con `enable_do_not_track` en el perfil (`navigator.doNotTrack="1"`) | `script.js` 200, **ninguna** petición `/api/send`, 0 filas. Con `data-do-not-track="true"` el tracker no envía nada, ni pageviews ni **clics**. Como el clic de Luciano sí llegó, su DNT estaba desactivado. |
| `data-domains` / hostname | payload `hostname` = `lucianogonzalez.dev` (el puerto no cuenta) | coincide; si no coincidiera, tampoco se enviarían eventos |
| Filtro de bots | UA de Edge sin ventana (`HeadlessChrome/… Edg/…`) y `launchPersistentContext` de Chromium por defecto | `/api/send` 200 `{"beep":"boop"}` y **0 filas**: Umami descarta los user agents de bot (`isbot`, desactivable con `DISABLE_BOT_CHECK`). Edge con ventana: aceptado. El UA de Luciano era un Edge normal (fila `edge-chromium`). |
| Carga tardía del script / `runtime-config.json` | línea de tiempo de arriba | el pageview sale siempre, sea cual sea el `readyState` en el que llega el script |
| Redirección de idioma `/es` | Edge `es-AR` abriendo `/es` | 1 pageview `/` (19:38:51) |
| Confianza del certificado local (solo arnés) | análisis (sin sonda: todas usan `ignoreHTTPSErrors`) | El arnés sirve los dos hosts con `tls internal` de Caddy, una CA en la que Windows/Edge no confían. Si Luciano abrió Edge **sin** `--ignore-certificate-errors` y aceptó la advertencia solo para `lucianogonzalez.dev`, el subrecurso `https://analytics.lucianogonzalez.dev:8443/script.js` falla en silencio (`net::ERR_CERT_AUTHORITY_INVALID`): no hay tracker, ni pageview, ni fila. Al abrir después el panel de Umami y aceptar ese host, las cargas siguientes sí se registran. Esas cargas no dejan rastro en la base, así que no se puede descartar que hubiera alguna antes de las 15:10:24. **No es un fallo de la integración y no puede ocurrir en producción**, donde ambos hosts tienen un certificado de confianza pública detrás de Cloudflare. Sus filas de 15:10–15:20 sí existen, así que el veredicto (A) se mantiene. Resultado: no descartable para cargas sin rastro; artefacto solo local. |
| Caché / service worker | perfil nuevo; el portfolio no registra service worker; `runtime-config.json` es `no-store` | sin efecto |
| Rango por defecto / zona horaria | `GET /stats` del panel con la ventana de 24 h contiene la fila tras refrescar (85 → 86) | incluida |

**Cómo puede confirmarlo Luciano:** con la pestaña de Overview abierta, abrir el portfolio en otra ventana y mirar **Realtime** (aparece en ≤ 10 s) o pulsar el botón de refrescar / recargar Overview. Para descartar DNT en Edge: `edge://settings/privacy`, opción "Enviar solicitudes de 'No realizar seguimiento'"; en la consola del portfolio, `navigator.doNotTrack` debe ser `null` o `"0"`. Con DNT activo no se envía **nada**, ni siquiera los clics. Para descartar el certificado local: con DevTools → Network abierto, recargar el portfolio y comprobar que `script.js` (host `analytics.lucianogonzalez.dev`) da 200 y que hay un `POST /api/send`. Si aparece `ERR_CERT_*` o `(failed)`, el certificado de ese host no está aceptado. Solución local: abrir antes `https://analytics.lucianogonzalez.dev:8443/` y aceptar la advertencia, o lanzar Edge con los mismos flags que el comando de Chrome (`--user-data-dir=… --host-resolver-rules=… --ignore-certificate-errors`, ejecutable `msedge.exe`). En producción no aplica.

Nota sobre visitantes: el ID de sesión de Umami es un hash de (IP, user agent, sitio, sal). Las sondas de Edge de D3 se agruparon con la sesión `edge-chromium` de Luciano (misma máquina y mismo UA), aunque con otro `visit_id`: `probe-initial.mjs` a las 19:38, `probe-dashboard.mjs` a las 19:41 y `probe-bfcache.mjs` (4 pageviews) a las 19:48:27–19:48:35. Esa sesión tiene ahora **12 pageviews y 1 evento**; solo los 4 pageviews de 15:10–15:20 y el `github-click` de 15:20:47 son de Luciano. Un mismo navegador en la misma máquina no suma un "visitante" nuevo en el mismo período de sal, aunque el perfil sea nuevo.

### 2. Matriz de pageviews (spec `analytics-matrix.spec.ts`, ejecución de regresión final)

Contexto nuevo, UA de Chrome de escritorio único por ejecución. "Total" = filas acumuladas de la sesión de la ejecución.

| Acción | Petición esperada | Petición observada | Fila persistida | Total |
|---|---|---|---|---|
| primera entrada `/` (contexto nuevo) | 1× POST `/api/send` pageview `/` | pageview `/` → 200 | pageview `/` | 1 |
| clic en el enlace de idioma EN (navegación completa) | 1× pageview `/en` | pageview `/en` → 200 | pageview `/en` | 2 |
| Atrás (a `/`) | 1× pageview `/` | pageview `/` → 200 | pageview `/` | 3 |
| Adelante (a `/en`) | 1× pageview `/en` | pageview `/en` → 200 | pageview `/en` | 4 |
| recargar `/en` | 1× pageview `/en` | pageview `/en` → 200 | pageview `/en` | 5 |
| navegación interna: enlace `#contact` de escritorio | ninguna (solo hash) | ninguna | ninguna | 5 |
| navegación interna: menú móvil (`pushState('#…')`) | ninguna (solo hash) | ninguna | ninguna | 5 |
| Atrás (entrada solo-hash) | ninguna | ninguna | ninguna | 5 |
| Adelante (entrada solo-hash) | ninguna | ninguna | ninguna | 5 |
| abrir `/es` (308 → `/`) | 1× pageview `/` | pageview `/` → 200 | pageview `/` (ninguna fila `/es`) | 6 |
| abrir `/en` directo | 1× pageview `/en` | pageview `/en` → 200 | pageview `/en` | 7 |
| abrir `/?utm_source=x&ref=y` | 1× pageview `/` sin query | pageview `/` → 200 (URL enviada sin `?`) | pageview `/`, `url_query` vacío | 8 |
| abrir `/en#contact` | 1× pageview `/en` sin hash | pageview `/en` → 200 (URL enviada sin `#`) | pageview `/en` | 9 |

Cada respuesta fue 200 con `sessionId` (aceptada, no `beep/boop`). No hubo duplicados ni filas extra durante la ventana de asentamiento de 2,5 s. Contrato aplicado: el portfolio es una página por idioma; la navegación entre secciones es solo de hash y por contrato (spec 4.9, `data-exclude-hash`) no cuenta como pageview. Umami 3.5.1 además ignora los cambios solo-hash en `popstate` (notas de la versión, #4787/#4788).

Atrás/Adelante en Edge real (`probe-bfcache.mjs`, perfil nuevo, con ventana): `pageshow persisted=false` en las cuatro cargas (el HTML se sirve con `Cache-Control: no-cache`), y se enviaron exactamente 4 pageviews (`/`, `/en`, `/`, `/en`). Riesgo residual, no observado: si algún navegador restaurase la página desde la bfcache, el tracker 3.5.1 no escucha `pageshow` y esa restauración no contaría como pageview. Es comportamiento de Umami, no de la integración.

### 3. Cuatro eventos con clics reales del UI

Nombres fijos del código (`data-umami-event` en `ContactSection`/`SiteNav`): `github-click`, `linkedin-click`, `email-click`, `cv-download`.

| Evento | Clic real | Peticiones | HTTP | Nombre exacto | Propiedades | Persistido | Visible en Umami | 1 clic = 1 evento |
|---|---|---|---|---|---|---|---|---|
| `github-click` | enlace de contacto (popup interceptado) | 1 | 200 + `sessionId` | sí | `data` = `{}`; claves del payload `data, hostname, language, name, referrer, screen, title, url, website` | 1 fila `event_type=2` `/en` | `metrics?type=event` de la ventana: `github-click` = 1 | sí |
| `linkedin-click` | idem | 1 | 200 | sí | idem | 1 fila | `linkedin-click` = 1 | sí |
| `email-click` | `mailto:` | 1 | 200 | sí | idem | 1 fila | `email-click` = 1 | sí |
| `cv-download` | enlace de CV (destino interceptado 204) | 1 | 200 | sí | idem | 1 fila | `cv-download` = 1 | sí |

Además, los dos enlaces `email-click` del hero (`ScrollScene`) con interacción real: el enlace de salto accesible, que es `sr-only` hasta recibir foco (se alcanza con **Tab** y se activa con **Enter**; el spec comprueba que está enfocado y visible), y el enlace del beat 3, que se alcanza con la **rueda del ratón** hasta que la escena le da `pointer-events-auto` y entonces se pulsa. Cada uno: 1 petición 200 y 1 fila `email-click`.

`event_data` de la sesión = 0 filas. Los eventos de la sesión son exactamente los cuatro nombres (`email-click` ×3: contacto y los dos del hero). 0 errores de consola. (El spec D2 cubre además el enlace CV de la barra de navegación.)

API de Umami frente a PostgreSQL, con el mismo token que usa el panel (login real del formulario): `GET /api/websites/<id>/stats` para la ventana de la ejecución (acotada por el primer y el último `created_at` de la propia sesión, es decir, por el reloj de Umami, para que un desfase entre el reloj del host y el del contenedor no recorte la primera fila) devolvió `pageviews=10`, igual que el `count(*)` de PostgreSQL en esa ventana (10). `metrics?type=event` dio `email-click` 3 y 1 para cada uno de los otros tres. El rango por defecto del panel ("Last 24 hours") devolvió 242 pageviews y contiene la ventana. (Ejecución final de la ronda de correcciones 1, 20:15:58–20:18:28 UTC.)

### 4. Realtime

Qué representa en 3.5.1 (`src/app/api/realtime/[websiteId]/route.ts`): agregados y registro de actividad de los **últimos 30 minutos** (`REALTIME_RANGE`, desde el inicio del minuto actual menos 30 min hasta ahora), con `totals` {views, visitors, events, countries}, URLs, referrers y la lista de eventos y pageviews recientes. La página lo pide cada 10 s. No es "usuarios conectados ahora": eso es el indicador de visitantes activos (`/api/websites/<id>/active`), también sondeado cada 10 s.

Prueba controlada (spec, test 3): página Realtime abierta y logueada, y un visitante **nuevo** (UA propio) que abre `/`, luego `/en` y hace clic en `github-click`:

| Paso | Petición | Visible en Realtime |
|---|---|---|
| abrir `/` | pageview `/` → 200 | sí, el pageview de la sesión del visitante aparece en la lista; primer avistamiento a los **10 s** (un ciclo de sondeo) |
| abrir `/en` | pageview `/en` → 200 | sí |
| clic `github-click` | evento → 200 | sí, y el texto `github-click` aparece en la página |

La prueba se hace **por sesión**: en el último payload de Realtime, las entradas del visitante son exactamente 2 `pageview` (`/`, `/en`), 1 `event` (`github-click`) y 1 entrada `session`. Los totales de toda la ventana no sirven como prueba porque la ventana se desliza. En la ejecución final pasaron de `{"views":145,"visitors":28,"events":35}` a `{"views":138,…}` mientras el visitante sumaba 2 vistas: salían filas de más de 30 minutos. Ese no-determinismo fue lo que hizo fallar la primera versión de la comprobación. En una ejecución anterior, sin otra actividad saliente, habían pasado de `{"views":48,"visitors":11,"events":18}` a `{"views":50,"visitors":12,"events":19}`. En `countries` = 0 porque la IP es local (sin GeoIP).

### 5. Analytics OFF (revalidación)

`off-variants.sh` recreó solo `web` de `portfolio-v1-analytics` con cada variante. Ejecutó el test OFF de D2 y el nuevo test OFF de D3, que abre `/` y `/en#contact` y hace clic en los cuatro enlaces de evento, y al final restauró ON (`runtime-config.json` vuelve a tener `trackerUrl` y `websiteId`).

| Variante | `/runtime-config.json` | `<script>` / `window.umami` | Peticiones a analytics (carga + 4 clics) | CSP sin el origen | Errores de consola | Filas nuevas | Resultado |
|---|---|---|---|---|---|---|---|
| ninguna variable | 200 `{}` `no-store` | 0 / `undefined` | 0 | sí | 0 | 0 | PASS |
| solo URL | idem | idem | 0 | sí | 0 | 0 | PASS |
| solo ID | idem | idem | 0 | sí | 0 | 0 | PASS |
| ID UUID nulo | idem | idem | 0 | sí | 0 | 0 | PASS |
| URL `javascript:` | idem | idem | 0 | sí | 0 | 0 | PASS |

### 6. Versión de Umami (fuentes oficiales)

- GitHub `umami-software/umami`, `releases/latest`: **v3.5.1** (2026-12-02), no es prerelease. La anterior estable es v3.5.0 (2026-11-12). Consultado el 2026-12-10 vía `gh api`. La pila sigue fijada a `ghcr.io/umami-software/umami:3.5.1@sha256:3a7d6bc4…22a0` (sin `latest`).
- Notas relevantes de v3.5.0 (el salto desde 3.4.x):
  - `APP_SECRET` obligatorio y explícito, ya sin fallback a `DATABASE_URL` (el arnés lo define).
  - Node ≥ 20.19.
  - Migración PostgreSQL `27_add_error_tracking`.
  - Desaparece `/api/config`.
  - Obliga a cambiar la contraseña del admin sembrado.
  - Error tracking opcional (`data-errors`, que no usamos).
  - `window.umamiConfig`.
  - Rotación de sal configurable (`SALT_ROTATION`, `ENABLE_CLIENT_SALT`).
  - `TRUSTED_PROXIES`.
- Notas relevantes de v3.5.1:
  - Tracker: registra pageviews en Atrás/Adelante, ignora cambios solo-hash y conserva el referrer (#4787/#4788).
  - Los clics en enlaces rastreados ya no esperan al colector.
  - Los eventos personalizados cuentan para la duración de la visita, así que una visita de una página con evento ya no es rebote.
  - Funnels: orden estricto. Goals/Funnels: vistas maximizadas con resumen de conversión.
  - Componente de Board "Event properties".
  - `IGNORE_ASN`.
  - Next.js 16.4.6 y Node 22.23.5 (parche de seguridad).
  - Sin migraciones nuevas.
- Documentación oficial (`docs.umami.is`):
  - Install: PostgreSQL mínimo v12.14; `DATABASE_URL` y `APP_SECRET` obligatorios; Node 20.19+.
  - Tracker configuration: `data-do-not-track` "is not a comprehensive privacy or consent-management solution"; `data-domains` compara con `window.location.hostname`; el auto-tracking incluye "path change detection".
  - Environment variables: "By default bots are excluded from statistics" (`DISABLE_BOT_CHECK`).
- Verificado en la pila local:
  - `package.json` del contenedor `3.5.1`, Node `v22.23.5`, PostgreSQL 17.12 (`healthy`).
  - Última migración `27_add_error_tracking` aplicada.
  - Login con la contraseña de scratch: 200. `admin`/`umami`: 401.
  - Alta y baja de un sitio de prueba (`d3-upgrade-check`, dominio `example.invalid`) por API: 200/200; el sitio ya no está en la tabla `website`.
  - `script.js` 200. Ingesta nueva confirmada (secciones 2 a 4).

### 7. Tabla final

| Caso | Acción en el navegador | Red | Persistido | Resultado en Umami | PASS/FAIL |
|---|---|---|---|---|---|
| Pageview inicial (reporte de Luciano) | Edge 158 real, perfil nuevo, primer acceso a `/` | `script.js` 200 → `/api/send` 200 `sessionId` 3 ms después | 1 pageview `/` | Overview abierta no cambia sola (sin sondeo); tras refrescar: 85 → 86; Realtime: visible | PASS (no es bug; panel sin auto-refresco) |
| Datos de la prueba de Luciano | Edge, 15:10 UTC | n/d (sin logs de acceso) | pageview 15:10:24 → evento 15:20:47 | ya en la base 10 min antes del clic | PASS |
| DNT activo | Edge con DNT | `script.js` 200, 0 `/api/send` | 0 | nada (tampoco clics) | PASS (comportamiento esperado) |
| UA sin ventana / bot | Edge y Chromium sin ventana | `/api/send` 200 `{"beep":"boop"}` | 0 | descartado por `isbot` | PASS (comportamiento esperado de Umami) |
| Primera entrada `/` | `goto /` | 1× pageview 200 | 1 `/` | API stats ventana = PostgreSQL | PASS |
| `/es` | `goto /es` (308) | 1× pageview `/` | 1 `/`, 0 `/es` | idem | PASS |
| `/en` | clic EN / `goto /en` | 1× pageview `/en` | 1 `/en` cada uno | idem | PASS |
| Navegación SPA (hash, `pushState`) | enlace `#contact`, menú móvil | 0 | 0 | — | PASS |
| Atrás / Adelante (entre documentos) | `goBack`/`goForward` | 1× pageview cada uno | 1 cada uno | — | PASS |
| Atrás / Adelante (solo hash) | `goBack`/`goForward` | 0 | 0 | — | PASS |
| Recarga | `reload` | 1× pageview | 1 | — | PASS |
| Query string | `/?utm_source=x&ref=y` | 1× pageview sin `?` | 1 `/`, query vacía | — | PASS |
| Hash | `/en#contact` | 1× pageview sin `#` | 1 `/en` | — | PASS |
| `github-click` | clic real | 1× evento 200 | 1, `event_data` 0 | métricas de evento: 1 | PASS |
| `linkedin-click` | clic real | 1× evento 200 | 1 | 1 | PASS |
| `email-click` | clic real | 1× evento 200 | 1 | 1 | PASS |
| `cv-download` | clic real (contacto; barra en D2) | 1× evento 200 | 1 | 1 | PASS |
| `email-click` del hero (×2) | Tab + Enter en el enlace de salto; rueda + clic en el enlace del beat 3 | 1× evento 200 cada uno | 1 cada uno | `email-click` = 3 en la ventana | PASS |
| Certificado local no aceptado (solo arnés) | Edge sin `--ignore-certificate-errors` | `script.js` `ERR_CERT_*` (análisis) | 0 | nada | n/a: no ocurre en producción; comprobable con DevTools |
| Realtime | visitante nuevo: `/`, `/en`, `github-click` | 3× 200 | 3 | visible en ≤ 10 s; +2 vistas, +1 visitante, +1 evento | PASS |
| OFF (5 variantes) | carga + 4 clics | 0 a analytics; `runtime-config` 200 `{}` | 0 | — | PASS |
| Versión | `gh api releases/latest` + pila | — | migración 27 | 3.5.1 = última estable; login, sitio, tracker e ingesta OK | PASS |

Regresión de la Fase D (pila ON). Ejecución original: 2026-12-10 **19:51–19:53:35 UTC**. Las sesiones de 19:45–19:48 fueron ejecuciones solo del spec de matriz. Repetición tras la ronda de correcciones 1: **20:15:58–20:18:28 UTC**. En ambas, `pnpm e2e:umami` dio **7 en verde y 2 omitidos** (los dos tests OFF, que requieren `UMAMI_E2E_MODE=off` y pasaron 5/5 por variante arriba). En `web/`: `pnpm lint`, `pnpm typecheck` (incluye `e2e/`) y `vitest` (155/155) en verde. `playwright test --list` no incluye ningún spec de analytics.

Totales en la base desechable al cerrar D3 (19:53 UTC): 182 filas en `website_event`. Son 132 pageviews (`/`: 44, `/en`: 88) y 50 eventos (`cv-download` 17, `email-click` 10, `github-click` 13, `linkedin-click` 10). `event_data` = 0. Sesiones: 6 `chrome` (ejecuciones automáticas) y 1 `edge-chromium` (Luciano + sondas de Edge de D3, misma sesión por hash).

Tras la ronda de correcciones 1 (20:18 UTC, incluye ejecuciones de D4 y las repeticiones de esta ronda): 350 filas. Son 244 pageviews (`/`: 85, `/en`: 159) y 106 eventos (`cv-download` 31, `email-click` 28, `github-click` 27, `linkedin-click` 20). `event_data` = 0. Sesiones: 17 `chrome` y 1 `edge-chromium` (12 pageviews + 1 evento).

## Fase D5 (2026-12-10): configuración final y verificación

Pila sin cambios (sin `down -v`). Configuración final por API y UI (scratch ignorado `.superpowers/umami-local/`), descrita en `docs/runbooks/UMAMI.md`: Goals con nombres en español, Board `Portfolio Overview` detallado (12 componentes), Dashboard personal (metrics bar, gráfico, 4 Goals, Realtime) y preferencias (`es-ES`, 24 h, Buenos Aires, 30 días).

Preferencias: se guardan en `localStorage` del navegador (`umami.locale`, `umami.timezone`, `umami.timeFormat`, `umami.date-range`), no en el servidor. Se fijaron desde **Settings > Preferences** con Playwright y se verificó que el Dashboard y el Board abren en "Últimos 30 días", en español y con `timezone=America/Argentina/Buenos_Aires` en las peticiones. Zona horaria: `pageviews?unit=hour&timezone=America/Argentina/Buenos_Aires` agrupó 67/11/4/57/105/25 vistas en las horas 10, 11, 12, 16, 17 y 18; PostgreSQL (UTC) las tenía en 13, 14, 15, 19, 20 y 21: UTC−3 correcto. PostgreSQL sigue en UTC.

Goals con tráfico controlado (`pnpm e2e:umami`, 7 en verde, 2 OFF omitidos; variantes OFF 5/5): antes, `cv-download` 10, `email-click` 10, `linkedin-click` 10 y `github-click` 17 sesiones convertidas de 18; después, 11, 11, 11 y 19 de 20. Eventos en PostgreSQL pasaron de 31/28/20/27 a 34/32/22/30: `email-click` ×3 de la sesión del spec no sumó 3 conversiones. El spec `analytics-matrix.spec.ts` comprueba ahora, contra PostgreSQL, que `goals/<id>/stats` devuelve sesiones distintas y no eventos.

Privacidad: tabla `share` con 0 filas, `shareId: null`, `GET /recorder` con `enabled: false`. `/runtime-config.json` mantiene `trackerUrl` y `websiteId`; el script del tracker no cambió. Las dos `Failed to fetch` del navegador del panel no se investigaron (probablemente la comprobación de versión externa, bloqueada por el mapeo de hosts del arnés).
