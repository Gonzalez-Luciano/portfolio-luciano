# Prueba local de ingesta de Umami (v1.0.0, Fase D, D2)

Evidencia de que el tracker del portfolio llega a una instancia **desechable** de Umami y que lo registrado coincide con el contrato de la especificación 4.9. Nada de esto toca producción, Cloudflare, DNS ni el dominio real: el navegador de prueba resuelve `lucianogonzalez.dev` y `analytics.lucianogonzalez.dev` a `127.0.0.1` y cualquier otro host es no resoluble.

El arnés vive solo en el directorio ignorado por Git `.superpowers/umami-local/` y **no** se añade a `compose.production.yaml`. Lo único versionado es el spec (`web/e2e/analytics-ingestion.spec.ts`), su configuración (`web/playwright.umami.config.ts`, script `pnpm e2e:umami`) y este documento. El spec no corre en `playwright test` ni en CI (`testIgnore` en `playwright.config.ts` y `UMAMI_E2E=1` obligatorio).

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
pnpm e2e:umami                               # ingesta con analytics ON
UMAMI_E2E_MODE=off pnpm e2e:umami            # contrato OFF (tras recrear solo `web` sin valores válidos)
```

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
- La verificación en la interfaz de Umami queda **pendiente de la prueba manual de Luciano**; la evidencia automatizada es por SQL.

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
