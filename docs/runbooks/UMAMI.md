# Runbook: configuración de Umami para el portfolio (v1.0.0)

Plantilla manual para configurar el sitio, los Goals y el Board de Umami de `lucianogonzalez.dev`. Está verificada contra la instancia **local desechable** descrita en `docs/testing/V1_UMAMI_LOCAL.md` (Fase D, D4). Este repositorio no despliega ni opera Umami en producción: la instancia productiva es un servicio independiente de operaciones (ver `docs/DEPLOYMENT.md`, "Activación operativa posterior de Umami y Search Console"). No se copia la base de datos local como plantilla: el Website ID local es descartable y producción tiene otro.

Qué se investigó y por qué cada función queda ON u OFF: `docs/testing/V1_UMAMI_FEATURES.md`.

## Versión fijada

| Componente | Imagen | Digest |
|---|---|---|
| Umami | `ghcr.io/umami-software/umami:3.5.1` | `sha256:3a7d6bc4a873db874c0674fd38cddb2507d416dc7beccacd19e2d196d02222a0` |
| PostgreSQL | `postgres:17.12-alpine` | `sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0` |

Verificadas en la prueba local (ver `V1_UMAMI_LOCAL.md`, "Imágenes fijadas" y "Versión de Umami"). Producción debe fijar una versión de forma deliberada (nunca `latest`); si cambia de 3.5.1, revisar antes las notas de la versión: los nombres de campos y componentes de Board de este runbook son los de 3.5.1.

## Ajustes del sitio (Website)

| Ajuste | Valor |
|---|---|
| Nombre | `Portfolio de Luciano González` |
| Dominio | `lucianogonzalez.dev` (el mismo en local y producción; no se cambia para acomodar `localhost`) |
| Share URL (`shareId`) | Sin definir (`null`). No hay enlace público |
| Replays / Heatmaps (`replayConfig`) | `replayEnabled: false`, `heatmapEnabled: false` (`recorderEnabled` resulta `false`) |
| Reset / Transfer / Teams | No se usan |

Notas:

- El sitio local tenía `heatmapEnabled: true` y `recorderEnabled: true` antes de D4 (no se determinó si fue el valor por defecto o un cambio hecho desde la UI). El tracker del portfolio no carga el grabador, pero se desactiva para que el endpoint del grabador del sitio responda `enabled: false`. Revisar este ajuste tras crear el sitio en producción.
- El dominio del sitio es descriptivo. La restricción efectiva de hostnames la aplica el tracker con `data-domains` (ver abajo).

## Tracker del portfolio

El portfolio inyecta el script en tiempo de ejecución a partir de `/runtime-config.json` (`web/src/lib/analytics.ts`, `trackerAttributes`). Atributos que añade al `<script>`:

| Atributo | Valor | Motivo |
|---|---|---|
| `data-website-id` | Website ID de la instancia | Identifica el sitio |
| `data-domains` | `lucianogonzalez.dev` | El tracker solo corre en ese hostname (`window.location.hostname`); localhost, `www` y previews no envían datos |
| `data-do-not-track` | `true` | Respeta DNT. La documentación aclara que no es una solución completa de privacidad ni de consentimiento |
| `data-exclude-search` | `true` | La query (`?utm_…`) no se guarda ni fragmenta rutas |
| `data-exclude-hash` | `true` | El hash no se guarda ni genera pageviews |

El script lleva además el marcador propio `data-portfolio-analytics="umami"` (evita montarlo dos veces; no es un atributo de Umami).

Deliberadamente **ausentes**: `data-performance` (sin Core Web Vitals) y `data-errors` (sin captura de excepciones), `data-auto-track`/`data-auto-pageview` (se usa el seguimiento automático por defecto, sin `umami.track()` manual en la carga). Comprobado en el código y en la prueba E2E de D3 que cada navegación de documento produce un pageview y las navegaciones solo-hash ninguno.

## Goals

Cuatro Goals de tipo evento, uno por evento real del código (constantes en `web/src/lib/analytics-events.ts`; los usos se encuentran con `grep data-umami-event web/src`: contacto, barra de navegación, escena principal y `ExternalLink`). No se renombran. Mismos Goals en el sitio de producción, creados a mano:

| Nombre del Goal | Tipo | Evento |
|---|---|---|
| CV download | Triggered event | `cv-download` |
| GitHub click | Triggered event | `github-click` |
| LinkedIn click | Triggered event | `linkedin-click` |
| Email click | Triggered event | `email-click` |

Cada Goal muestra visitantes convertidos sobre visitantes totales del rango y la tasa de conversión (convertidos / totales). En 3.5.1 un Goal es un reporte guardado (`type: goal`) con `parameters: { type: 'event', value: '<evento>' }`.

### Cómo crearlos en la UI

Desde el menú del sitio (Behavior > Goals) del panel de 3.5.1: botón **Goal**, nombre, tipo "Triggered event" y el nombre exacto del evento. Repetir cuatro veces. Los Goals aparecen como tarjetas con la tasa de conversión.

## Board `Portfolio Overview`

Board **privado** (tipo `website`, atado al sitio; sin team, sin share). Contiene solo componentes que existen en el registro de 3.5.1 (`boardComponentRegistry`); filas, de arriba abajo:

| Fila | Componentes | Título de columna |
|---|---|---|
| 1 | Metrics bar (`WebsiteMetricsBar`): Visitors, Visits, Views, Bounce rate, Visit duration | |
| 2 | Visitors chart (`WebsiteChart`): vistas y visitantes en el tiempo | |
| 3 | Goal x4 (`Goal`): CV download, GitHub click, LinkedIn click, Email click | |
| 4 | Event metrics bar (`EventsMetricsBar`) + Metrics table `event` (10 filas) | Eventos |
| 5 | Metrics table `path` (10) + Metrics table `referrer` (10) | Páginas, Referrers |
| 6 | Metrics table `device` (5) + `browser` (5) + `country` (5) | Dispositivos, Navegadores, Países |

No incluye Revenue, Funnel, UTM, World map, Weekly traffic ni los componentes Realtime (hay un panel Realtime propio; ver más abajo). "Views / Visits / Visitors" salen de la Metrics bar; "Countries" depende de GeoIP: en local queda vacío (IP de loopback) y en producción debe verificarse según cómo opere el ingreso (por ejemplo, cabeceras de Cloudflare) antes de darlo por útil.

Los componentes y sus parámetros se guardan en `board.parameters.rows[].columns[].component`.

UI: menú **Boards** > **Add board** (nombre, descripción, tipo Website y el sitio) > **Design** del Board; añadir filas y, en cada columna, elegir el componente (Metrics bar, Visitors chart, Goal con el Goal guardado, Metrics table con el tipo y número de filas). No tocar **Share**. Esta ruta de UI se tomó de la navegación observada del panel; la composición real se aplicó por API y se verificó renderizada.

## ON / OFF

| Función | Estado en v1.0.0 | Nota |
|---|---|---|
| Pageviews, Overview, Events | ON | Núcleo |
| Goals (4) | ON | Ver arriba |
| Board `Portfolio Overview` (privado) | ON | |
| Realtime | ON (viene con el sitio, sin configurar) | Ver "Realtime" |
| Funnels | OFF | Sin flujo multipaso; pageview → CV duplicaría el Goal |
| Journeys | OFF | Exploratorio; revisar con tráfico real |
| Cohorts / Segments | OFF | Sin volumen ni preguntas que lo justifiquen |
| Retention | OFF | Sitio de visita única; sin cuentas |
| Revenue | OFF | No hay ingresos |
| Links (enlaces cortos UTM) | OFF | No se usan campañas con enlaces cortos |
| Pixels | OFF | No hay correo ni páginas sin JS que medir |
| Performance (`data-performance`) | OFF | Posible RUM futuro (LCP/INP/CLS/FCP/TTFB) |
| Error tracking (`data-errors`) | OFF | Sin captura de errores del cliente |
| Replays / Heatmaps | OFF | Privacidad; no se carga el grabador |
| Compartir públicamente (sitio o Board) | OFF | `shareId` nulo; sin shares del Board |
| Teams | OFF | Un solo usuario administrador |

## Diferencias entre local y producción

| Aspecto | Local desechable | Producción |
|---|---|---|
| Instancia | `https://analytics.lucianogonzalez.dev:8443` (Caddy `tls internal`, `/etc/hosts`/`--host-resolver-rules` solo en el navegador de prueba) | Servicio independiente de operaciones, fuera del compose del portfolio |
| Website ID | UUID descartable (no versionado) | Otro UUID, generado al crear el sitio en la instancia productiva |
| URL del tracker | `…:8443/script.js` | URL real del `script.js` de la instancia |
| Portfolio | `https://lucianogonzalez.dev:8443` resuelto a `127.0.0.1` | `https://lucianogonzalez.dev` tras Cloudflare |
| Datos | Sintéticos, se pueden perder | Reales; backup propio, separado del portfolio |
| GeoIP / Countries | Sin datos | A verificar |
| Credenciales | Contraseña aleatoria en archivo de scratch ignorado por Git | Gestionadas por operaciones; rotar la credencial inicial del administrador |

## Configuración futura en producción (subdominio y variables)

1. Operaciones levanta Umami como servicio independiente (imagen fijada, PostgreSQL 12.14 o superior, persistencia y backups propios, `APP_SECRET` explícito) bajo su propio subdominio, por ejemplo `analytics.lucianogonzalez.dev`. Nunca bajo `/admin` del portfolio ni dentro de `compose.production.yaml`.
2. Crear el sitio con nombre y dominio de la tabla anterior, aplicar los Goals y el Board de este runbook y desactivar `replayConfig`.
3. Entregar a la configuración de runtime del portfolio las variables `UMAMI_TRACKER_URL` (URL completa de `script.js`, HTTPS) y `UMAMI_WEBSITE_ID` (UUID del sitio productivo); sus nombres y el contrato `/runtime-config.json` están en `docs/DEPLOYMENT.md` ("Activación posterior de analítica") y en `compose.production.yaml`. Reiniciar solo el contenedor `web`: la imagen, el digest y la release no cambian.
4. Verificar la CSP/gateway: el origen de Umami solo se permite cuando ambos valores son válidos.

## Validaciones realizadas en local (D4)

| Comprobación | Resultado |
|---|---|
| Goals tras tráfico sintético controlado (`pnpm e2e:umami`: 7 pruebas OK) | Cada Goal ganó al menos un visitante convertido: `cv-download`, `linkedin-click`, `email-click` pasaron de 4/7 a 5/10 (50 %); `github-click` de 7/7 a 9/10 (90 %) |
| Pageviews y eventos | Estadísticas de la API coinciden con PostgreSQL en la ventana de la ejecución (ver `V1_UMAMI_LOCAL.md`) |
| Realtime | El pageview de un visitante nuevo aparece en un ciclo de sondeo (10 s); totales crecieron +2 vistas, +1 visitante, +1 evento; visitantes activos > 0 |
| Board | Existe, tipo `website`, 13 componentes, sin shares; se renderiza en la UI con los cuatro Goals con sus porcentajes |
| Sitio no compartido | `shareId: null`, `GET /shares` del sitio y del Board vacíos |
| Script del tracker | Sin `data-performance` ni `data-errors` (solo los atributos de la tabla) |

## Prueba posterior al despliegue

Con el sitio productivo y las variables de runtime puestas, desde un navegador normal (no el del administrador, o con DNT desactivado):

1. `GET /runtime-config.json` devuelve `200` con `umami.trackerUrl` y `umami.websiteId` del sitio productivo; el `<script>` del tracker tiene exactamente los cinco `data-*` de Umami de la tabla, más el marcador propio `data-portfolio-analytics="umami"`.
2. Abrir `https://lucianogonzalez.dev/` y `/en`: un pageview cada uno, rutas `/` y `/en`, sin query ni hash.
3. Con Realtime abierto, ver el pageview en unos 10 s.
4. Un clic en cada enlace (CV, GitHub, LinkedIn, correo): un evento por clic, nombre exacto, sin propiedades.
5. Refrescar el Overview o el Board y comprobar que los cuatro Goals muestran una conversión.
6. Confirmar que el sitio no es público (`shareId` vacío), que `/admin` del portfolio no menciona Umami y que, quitando una de las dos variables, la analítica queda OFF (`/runtime-config.json` = `{}`).

## Realtime

En 3.5.1 Realtime muestra agregados y actividad de los **últimos 30 minutos** (vistas, visitantes, eventos y países, URLs, referrers y lista de eventos recientes), y se sondea cada 10 s. No es "usuarios conectados ahora": ese es el indicador de visitantes activos del sitio. Es la vista a usar para comprobar una prueba en vivo.

## El Overview no se refresca solo

Las consultas del Overview (y de los Boards) no se repiten automáticamente: Umami 3.5.1 no vuelve a pedir datos al enfocar la pestaña y cachea 60 s. Una pestaña abierta antes de una visita mostrará el número viejo hasta recargar, cambiar de vista o de rango o pulsar refrescar. Un pageview "que no aparece" hasta hacer otra acción es esto, no un fallo del tracker (evidencia en `V1_UMAMI_LOCAL.md`, Fase D3).

## Script idempotente (propuesta, no implementada)

La configuración es corta (un sitio, cuatro Goals, un Board) y cabe en un runbook manual. Si en el futuro hay que repetirla (otra instancia, restauración), se propone un script que, autenticado contra la API, haga: `POST /api/websites/<id>` con nombre/dominio/`replayConfig`; listar `GET /api/websites/<id>/goals` y crear o actualizar cada Goal por `parameters.value`; y crear o actualizar el Board `Portfolio Overview` por nombre con `POST /api/boards` / `POST /api/boards/<id>`. No debe imprimir credenciales ni versionar IDs.
