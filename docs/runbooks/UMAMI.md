# Runbook: configuración de Umami para el portfolio (v1.0.0)

Describe exactamente la configuración final de Umami para `lucianogonzalez.dev`: sitio, tracker, Goals, Dashboard personal, Board, preferencias, funciones apagadas, privacidad y arquitectura de producción prevista. Está verificada contra la instancia **local desechable** (`docs/testing/V1_UMAMI_LOCAL.md`, Fase D). Este repositorio no despliega ni opera Umami en producción: la instancia productiva es un servicio independiente de operaciones (ver `docs/DEPLOYMENT.md`, "Activación operativa posterior de Umami y Search Console"). No se copia la base de datos local como plantilla: el Website ID, los IDs de Goals y de Boards locales son descartables y producción genera los suyos.

Qué se investigó y por qué cada función queda ON u OFF: `docs/testing/V1_UMAMI_FEATURES.md`.

## Versión fijada

| Componente | Imagen | Digest |
|---|---|---|
| Umami | `ghcr.io/umami-software/umami:3.5.1` | `sha256:3a7d6bc4a873db874c0674fd38cddb2507d416dc7beccacd19e2d196d02222a0` |
| PostgreSQL | `postgres:17.12-alpine` | `sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0` |

Producción debe fijar una versión de forma deliberada (nunca `latest`). Los nombres de componentes de Board, de campos y las rutas de API de este runbook son los de **3.5.1**; no se usan funciones de 3.6 en adelante. Si la versión cambia, revisar antes las notas de la versión.

## Arquitectura de producción prevista

```text
lucianogonzalez.dev            -> portfolio (Cloudflare -> Caddy global -> 127.0.0.1:8000)
lucianogonzalez.dev/admin      -> Laravel / Filament (login propio; Cloudflare Access opcional)
analytics.lucianogonzalez.dev  -> Umami (servicio independiente)
```

`analytics.lucianogonzalez.dev` es el subdominio **aprobado** para el Umami de producción. Es arquitectura planificada: no existe aún, y este repositorio no crea DNS, Cloudflare ni despliegue.

- Umami es una aplicación Docker aparte, con su propio PostgreSQL, volúmenes, backups (aislados de los del portfolio), login y ciclo de vida. Lo opera operaciones, fuera de `compose.production.yaml` del portfolio y nunca bajo `/admin`.
- El panel de estadísticas exige login de Umami. Solo la ingesta del tracker (`/script.js` y `/api/send`) es pública, porque el navegador del visitante tiene que llegar a ella; es un asunto distinto del panel.
- El portfolio solo recibe dos valores de runtime: `UMAMI_TRACKER_URL` y `UMAMI_WEBSITE_ID` (ver "Configuración futura en producción").

## Sitio (Website)

| Ajuste | Valor |
|---|---|
| Nombre | `Portfolio de Luciano González` |
| Dominio | `lucianogonzalez.dev` (el mismo en local y producción; no se cambia para acomodar `localhost`) |
| Share URL (`shareId`) | Sin definir (`null`). No hay enlace público |
| Replays / Heatmaps (`replayConfig`) | `replayEnabled: false`, `heatmapEnabled: false` (el endpoint del grabador responde `enabled: false`) |
| Reset / Transfer / Teams | No se usan |

Notas:

- El sitio local tenía `recorderEnabled` y `heatmapEnabled` activos antes de D4 (no se determinó si era el valor por defecto o un cambio desde la UI). Tras guardar `replayConfig` con ambos en `false`, 3.5.1 deriva `recorderEnabled = replayEnabled || heatmapEnabled` y el valor guardado ya no contiene claves de activación (puede mostrar los parámetros de muestreo por defecto: es normal). Revisar este ajuste tras crear el sitio productivo.
- El dominio del sitio es descriptivo. La restricción efectiva de hostnames la aplica el tracker con `data-domains`.
- Error tracking, Performance, Revenue y demás funciones apagadas: ver "ON / OFF".

## Tracker del portfolio

El portfolio inyecta el script en tiempo de ejecución a partir de `/runtime-config.json` (`web/src/lib/analytics.ts`, `trackerAttributes`). Atributos que añade al `<script>`:

| Atributo | Valor | Motivo |
|---|---|---|
| `data-website-id` | Website ID de la instancia | Identifica el sitio |
| `data-domains` | `lucianogonzalez.dev` | El tracker solo corre en ese hostname; localhost, `www` y previews no envían datos |
| `data-do-not-track` | `true` | Respeta DNT. No es una solución completa de privacidad ni de consentimiento |
| `data-exclude-search` | `true` | La query (`?utm_…`) no se guarda ni fragmenta rutas |
| `data-exclude-hash` | `true` | El hash no se guarda ni genera pageviews |

Además lleva el marcador propio `data-portfolio-analytics="umami"` (evita montarlo dos veces; no es un atributo de Umami). Deliberadamente **ausentes**: `data-performance`, `data-errors`, `data-auto-track`.

Seguimiento aceptado: el pageview lo registra el seguimiento automático del tracker en cada navegación de documento (incluidos Atrás/Adelante); las navegaciones solo-hash no generan pageview. **No** se añade seguimiento manual de pageviews ni `umami.track()` en la carga. Solo se reabre ante una regresión reproducible (spec `analytics-matrix.spec.ts`).

### Eventos

Cuatro eventos fijos, sin propiedades, definidos en `web/src/lib/analytics-events.ts` (usos: `grep data-umami-event web/src`). Los nombres técnicos no se renombran:

`cv-download`, `email-click`, `linkedin-click`, `github-click`.

## Goals

Cuatro Goals de tipo evento (en 3.5.1 un Goal es un reporte guardado `type: goal` con `parameters: { type: 'event', value: '<evento>' }`). Nombre visible en español, en este orden de prioridad:

| # | Nombre del Goal | Tipo | Evento |
|---|---|---|---|
| 1 | Descarga de CV | Triggered event | `cv-download` |
| 2 | Contacto por email | Triggered event | `email-click` |
| 3 | Visita a LinkedIn | Triggered event | `linkedin-click` |
| 4 | Visita a GitHub | Triggered event | `github-click` |

La descripción de cada Goal es `Evento <nombre>`. Un Goal cuenta **visitantes (sesiones) convertidos** sobre visitantes totales del rango: varios clics de una misma sesión son una sola conversión. El orden de prioridad lo fija el orden de los componentes del Board y del Dashboard; la lista de Goals del sitio en la UI no es reordenable.

UI: sitio > **Goals** > **Goal**; nombre, tipo "Triggered event" y el nombre exacto del evento. Repetir cuatro veces.

## Board `Portfolio Overview` (detallado)

Board **privado** (tipo `website`, atado al sitio; sin team, sin share). Descripción: `Vista privada del portfolio: tráfico, comportamiento, eventos y objetivos.` Es el tablero analítico detallado; no se simplifica. 12 componentes, de arriba abajo:

| Fila | Componente (3.5.1) | Título | Límite |
|---|---|---|---|
| 1 | `WebsiteMetricsBar`: Visitantes, Visitas, Vistas, Porcentaje de rebote, Tiempo promedio de visita | | |
| 2 | `WebsiteChart`: Visitantes y Vistas en el tiempo | | |
| 3 | `Goal` x4, en orden: Descarga de CV, Contacto por email, Visita a LinkedIn, Visita a GitHub | | |
| 4 | `MetricsTable` `path` | Páginas | 10 |
| 4 | `MetricsTable` `referrer` | Referrers | 10 |
| 5 | `MetricsTable` `event` | Eventos | 10 |
| 6 | `MetricsTable` `device` | Dispositivos | 5 |
| 6 | `MetricsTable` `browser` | Navegadores | 5 |
| 6 | `MetricsTable` `country` | Países | 5 |

Puntos a tener en cuenta:

- Los Goals son componentes individuales (`Goal` con `props.reportId` del Goal guardado), soportados en 3.5.1. Cada uno muestra visitantes convertidos / totales y el porcentaje.
- Páginas muestra todas las rutas (`/`, `/en` y cualquier otra). Referrers muestra solo fuentes reales; "No hay información disponible" es correcto sin referrers. Eventos lista los cuatro eventos ordenados por recuento y, con el límite de 10, no oculta eventos futuros.
- Países: aprobado. Vacío en local (IP de loopback) no es un error. En producción depende de que el ingreso preserve la IP real del cliente: ver "Local frente a producción".
- Los títulos de los `MetricsTable` y de los Goals se muestran en español; las etiquetas nativas de Umami siguen la traducción oficial del idioma elegido.
- **No** incluye Realtime (hay una sección Realtime nativa y un resumen en el Dashboard), Revenue, Funnels, Journeys, Cohorts, Retention, Segments, Pixels, Links, Performance, Errors ni World map. Tampoco la Event metrics bar ni Weekly traffic.
- Los componentes se guardan en `board.parameters.rows[].columns[].component`. Con ancho útil menor (por ejemplo 1440 px con la barra lateral abierta) la cuarta tarjeta de Goal puede recortarse; plegar la barra lateral o usar una ventana más ancha.

UI: **Boards** > **Add board** (nombre, descripción, tipo Website y el sitio) > **Diseño**: añadir filas y, en cada columna, elegir el componente (Metrics bar, Visitors chart, Goal con el Goal guardado, Metrics table con el tipo y el número de filas) y el título. No tocar **Share**.

## Dashboard personal (Panel de control)

El Dashboard personal es un board especial del usuario (`type: dashboard`; `GET/POST /api/dashboard`; UI: **Panel de control** > **Diseño**). Es un resumen, no sustituye al Board. Origen de datos: solo el sitio del portfolio. Componentes:

| Fila | Componente | Contenido |
|---|---|---|
| 1 | `WebsiteMetricsBar` | Visitantes, Visitas, Vistas, Porcentaje de rebote, Tiempo promedio de visita |
| 2 | `WebsiteChart` | Visitantes y Vistas |
| 3 | `Goal` x4 | Mismo orden que el Board |
| 4 | `RealtimeActiveUsers` + `RealtimeHeader` | Visitantes en línea ahora y vistas, visitantes, eventos y países de los últimos 30 min |

Realtime responde "¿hay alguien viendo el portfolio ahora?" (Active users) sin sobrecargar. No copia Páginas, Referrers, Dispositivos, Navegadores, Países ni el detalle de Eventos. Como es un tablero mixto, cada componente muestra la etiqueta del sitio.

## Preferencias del usuario, zona horaria y rango de fechas

En 3.5.1 las preferencias **no son del servidor**: viven en el `localStorage` del navegador (`umami.locale`, `umami.timezone`, `umami.timeFormat`, `umami.date-range`). La tabla `user` no guarda preferencias, así que no hay API que las fije ni se pueden aplicar a otro navegador: se fijan una vez por navegador en **Settings > Preferences** (menú del usuario, abajo a la izquierda).

| Preferencia | Valor | Notas |
|---|---|---|
| Language | `Español` (`es-ES`) | Etiquetas nativas con la traducción oficial. También existen otros locales; no se usa ninguno distinto |
| Timezone | Buenos Aires (`America/Argentina/Buenos_Aires`) | Chromium solo ofrece el alias `America/Buenos_Aires`; Umami lo convierte a `America/Argentina/Buenos_Aires` en las consultas (comprobado en las peticiones `timezone=`). Si el navegador ofrece la forma canónica, elegirla |
| Time format | `24-hour` | Valores: `auto`, `12h`, `24h` |
| Default date range | `Last 30 days` | Valores: Today, Last 24 hours (por defecto de fábrica), This week, Last 7 days, This month, Last 30 days, Last 90 days, This year, Last 6 months, Last 12 months, Custom range |

Cómo funciona el rango en 3.5.1: es una preferencia por navegador (`umami.date-range`) y es el rango con el que abren el Dashboard, los Boards y las páginas del sitio. Cambiar el rango desde el selector de una página no la cambia: se guarda en la URL. No existe un rango por Board ni a nivel de servidor. Verificado: con `30day` el Dashboard y el Board abren en "Últimos 30 días". La zona horaria se aplica a la agrupación (por ejemplo, `pageviews?unit=hour&timezone=America/Argentina/Buenos_Aires` agrupa a las 10:00 lo que PostgreSQL guarda a las 13:00 UTC; Argentina es UTC−3). PostgreSQL y el servidor siguen en UTC: no se cambian.

## ON / OFF

| Función | Estado en v1.0.0 | Nota |
|---|---|---|
| Pageviews, Overview, Events | ON | Núcleo |
| Goals (4) | ON | Ver arriba |
| Board `Portfolio Overview` (privado) y Dashboard personal | ON | |
| Realtime | ON (nativo; resumen en el Dashboard) | Ver "Realtime" |
| Funnels, Journeys, Cohorts, Segments, Retention | OFF | Ver `V1_UMAMI_FEATURES.md` |
| Revenue | OFF | No hay ingresos; sin componentes de Revenue |
| Links, Pixels | OFF | Sin campañas ni correo que medir |
| Performance (`data-performance`), Error tracking (`data-errors`) | OFF | Posible RUM futuro |
| Replays / Heatmaps | OFF | Privacidad; no se carga el grabador |
| Compartir públicamente (sitio o Board) | OFF | `shareId` nulo; tabla `share` vacía |
| Teams | OFF | Un solo usuario administrador |

## Privacidad

Todo es privado: el sitio no tiene `shareId`, la tabla `share` está vacía, el Board y el Dashboard no tienen enlace público y `GET /shares` del sitio y del Board devuelve vacío. Revisar tras crear el sitio productivo.

## Local frente a producción

| Aspecto | Local desechable | Producción |
|---|---|---|
| Instancia | `https://analytics.lucianogonzalez.dev:8443` (Caddy `tls internal`; mapeo a `127.0.0.1` solo en el navegador de prueba) | `analytics.lucianogonzalez.dev`, servicio independiente de operaciones, fuera del compose del portfolio |
| Website ID | UUID descartable (no versionado) | Otro UUID, generado al crear el sitio |
| URL del tracker | `…:8443/script.js` | URL real de `script.js` de la instancia |
| Portfolio | `https://lucianogonzalez.dev:8443` resuelto a `127.0.0.1` | `https://lucianogonzalez.dev` tras Cloudflare |
| Datos | Sintéticos, se pueden perder | Reales; backup propio, separado del portfolio |
| Countries / GeoIP | Sin datos (IP de loopback) | Depende de que Umami reciba la IP real del visitante y de su origen geográfico (ver abajo) |
| IP real del cliente | n/d | Operaciones debe asegurar que el ingreso (Cloudflare, Caddy global) la preserve hacia Umami |
| Credenciales | Contraseña aleatoria en archivo de scratch ignorado por Git | Gestionadas por operaciones; rotar la credencial inicial del administrador |

Countries y la IP real (según la documentación oficial de variables de entorno): Umami usa primero las cabeceras de ubicación del CDN o proxy y, si no hay, la base GeoIP local (`GEO_DATABASE_URL`); `CLIENT_IP_HEADER` indica la cabecera con la IP del cliente y, desde 3.5.0, `TRUSTED_PROXIES` (lista de IP o CIDR de los proxies propios) hace que Umami lea `X-Forwarded-For`/`Forwarded` de derecha a izquierda saltando los proxies de confianza; sin él usa la dirección más a la izquierda, que el cliente puede falsear. Si Cloudflare envía solo el país (`CF-IPCountry`), `SKIP_LOCATION_HEADERS=1` fuerza la base local para región y ciudad. Qué combinación aplica depende de la topología real; es decisión de operaciones y se valida tras el despliegue. Mientras tanto, Países vacío no es un fallo de configuración del portfolio.

## Configuración futura en producción

1. Operaciones levanta Umami como servicio independiente (imagen fijada, PostgreSQL 12.14 o superior, persistencia y backups propios, `APP_SECRET` explícito, `TRUSTED_PROXIES`/`CLIENT_IP_HEADER` según el ingreso) bajo `analytics.lucianogonzalez.dev`.
2. Entrar, rotar la credencial inicial del administrador y crear el sitio con nombre y dominio de este runbook.
3. Recrear Goals, Board, Dashboard y preferencias siguiendo "Cómo recrearlo".
4. Entregar al runtime del portfolio `UMAMI_TRACKER_URL` (URL completa de `script.js`, HTTPS) y `UMAMI_WEBSITE_ID` (UUID del sitio productivo); sus nombres y el contrato `/runtime-config.json` están en `docs/DEPLOYMENT.md` ("Activación posterior de analítica") y en `compose.production.yaml`. Reiniciar solo el contenedor `web`: imagen, digest y release no cambian.
5. Verificar que la CSP/gateway permite el origen de Umami solo cuando ambos valores son válidos.

## Cómo recrearlo

Manual, en este orden (las secciones anteriores dan los valores):

1. **Sitio**: nombre y dominio; Replays/Heatmaps apagados; sin Share URL.
2. **Goals**: los cuatro de la tabla, con nombres en español y el evento exacto.
3. **Board**: **Boards > Add board**, tipo Website, nombre `Portfolio Overview`, descripción de arriba; diseñar las seis filas de la tabla (componentes, títulos, límites 10/10/10/5/5/5).
4. **Dashboard**: **Panel de control > Diseño**; las cuatro filas de la tabla del Dashboard, eligiendo el sitio del portfolio en cada componente.
5. **Preferencias** en cada navegador de revisión: Language, Timezone, Time format y Default date range.
6. Comprobar con "Prueba posterior al despliegue".

Alternativa por API (3.5.1, con el token del login): `POST /api/websites/<id>` (nombre, dominio, `replayConfig`), `POST /api/websites/<id>/goals`, `POST /api/boards` o `/api/boards/<id>` y `POST /api/dashboard` con `{ name, description, parameters: { rows: [{ id, columns: [{ id, component: { type, entityType: "website", entityId, title?, props? } }] }] } }`. Las acentuaciones deben enviarse como JSON UTF-8 válido. Un script idempotente que haga esto no se implementa: la configuración es corta y cabe en este runbook. Si hubiera que repetirla a menudo (otra instancia, restauración), se propone un script que busque o cree cada Goal por `parameters.value` y cada Board por nombre, sin imprimir credenciales ni versionar IDs.

## Validaciones realizadas en local (Fase D)

| Comprobación | Resultado |
|---|---|
| Goals con tráfico controlado (`pnpm e2e:umami`: 7 en verde, 2 OFF omitidos) | Cada Goal ganó una conversión por la sesión del spec: 10 a 11 (de 18 a 20 visitantes) en `cv-download`, `email-click` y `linkedin-click`; 17 a 19 en `github-click` (dos sesiones). `email-click` recibió 3 clics de la misma sesión y sumó 1 conversión. El spec comprueba contra PostgreSQL que `num` = sesiones distintas por evento |
| Board | 12 componentes en el orden de arriba, sin shares; se renderiza en español con "Últimos 30 días" |
| Dashboard | Los componentes de la tabla, solo el sitio del portfolio; se renderiza con Realtime |
| Preferencias | `es-ES`, `24h`, Buenos Aires y `30day` aplicados desde la UI y verificados en `localStorage` y en las peticiones (`timezone=America/Argentina/Buenos_Aires`) |
| Realtime | El pageview de un visitante nuevo aparece en un ciclo de sondeo (10 s), luego la navegación y el evento |
| Privacidad | `shareId: null`, tabla `share` con 0 filas, `GET /shares` vacío |
| Script del tracker | Sin `data-performance` ni `data-errors`; los atributos de la tabla |

## Prueba posterior al despliegue

Con el sitio productivo y las variables de runtime puestas, desde un navegador normal (no el del administrador, o con DNT desactivado):

1. `GET /runtime-config.json` devuelve `200` con `umami.trackerUrl` y `umami.websiteId` del sitio productivo; el `<script>` tiene los cinco `data-*` de Umami de la tabla y el marcador `data-portfolio-analytics`.
2. Abrir `https://lucianogonzalez.dev/` y `/en`: un pageview cada uno, rutas `/` y `/en`, sin query ni hash.
3. Con Realtime abierto, ver el pageview en unos 10 s.
4. Un clic en cada enlace (CV, GitHub, LinkedIn, correo): un evento por clic, nombre exacto, sin propiedades.
5. Recargar el Dashboard y el Board: los cuatro Goals muestran una conversión y los números coinciden.
6. Países: comprobar si aparece el país; si no, revisar con operaciones la IP real y la configuración de GeoIP.
7. Confirmar que el sitio no es público (`shareId` vacío), que `/admin` del portfolio no menciona Umami y que, quitando una de las dos variables, la analítica queda OFF (`/runtime-config.json` = `{}`).

## Realtime

En 3.5.1 Realtime muestra agregados y actividad de los **últimos 30 minutos** (vistas, visitantes, eventos y países, URLs, referrers y lista de eventos recientes) y se sondea cada 10 s. El indicador de visitantes activos del sitio (`RealtimeActiveUsers`) es el equivalente a "usuarios en línea ahora". Es la vista para comprobar una prueba en vivo.

## El Overview no se refresca solo

Las consultas del Overview, del Dashboard y de los Boards no se repiten automáticamente: Umami 3.5.1 no vuelve a pedir datos al enfocar la pestaña y cachea 60 s. Una pestaña abierta antes de una visita mostrará el número viejo hasta recargar, cambiar de vista o de rango. Un pageview "que no aparece" hasta hacer otra acción es esto, no un fallo del tracker (evidencia en `V1_UMAMI_LOCAL.md`, Fase D3).
