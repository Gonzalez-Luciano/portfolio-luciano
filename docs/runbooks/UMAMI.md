# Contrato de analítica: lo que el portfolio espera de un proveedor Umami

Este documento describe solo la **interfaz** entre el portfolio y un servidor Umami. No es un runbook operativo. La analítica es opcional: el portfolio funciona igual sin ella.

## Qué no está en este repositorio

El servicio Umami, su base de datos PostgreSQL, su persistencia, backups, actualizaciones, la configuración del sitio y de los paneles, y su despliegue pertenecen a un repositorio privado de infraestructura, `Gonzalez-Luciano/luciano-vps-infra`. Este repositorio no contiene ni debe contener un servicio Umami (`compose.production.yaml` no lo define).

Hostname previsto para el proveedor de producción: `analytics.lucianogonzalez.dev`, independiente del portfolio (`lucianogonzalez.dev`). Es un hecho de arquitectura planificada; este repositorio no crea DNS ni despliegue.

## Variables de runtime

El portfolio recibe exactamente dos valores públicos (no secretos), en el contenedor `web` y en tiempo de ejecución (no de build):

| Variable | Semántica |
|---|---|
| `UMAMI_TRACKER_URL` | URL completa del `script.js` del tracker, `http(s)`, sin credenciales embebidas, host de caracteres de hostname con puerto opcional, hasta 2048 caracteres. |
| `UMAMI_WEBSITE_ID` | UUID del sitio en Umami (no se acepta el UUID nulo). |

Fijarlas o quitarlas solo requiere reiniciar el contenedor `web`: la imagen, su digest y la release no cambian. Definidas en `compose.production.yaml` (vacías por defecto) y documentadas en `docs/DEPLOYMENT.md`.

## Comportamiento OFF

Si falta cualquiera de las dos variables, o alguna es inválida, la analítica queda OFF: `GET /runtime-config.json` responde `200` con el cuerpo `{}` (nunca `404`) y `Cache-Control: no-store`; no se inyecta ningún `<script>`, no se hace ninguna petición a terceros y la CSP no contiene ningún origen de analítica. Con ambas válidas, el documento contiene `{"umami":{"trackerUrl":"…","websiteId":"…"}}`. El front trata cualquier documento sin una entrada `umami` completa como OFF y, si el tracker falla, no se afecta la navegación.

## CSP

`infra/docker/web/entrypoint.sh` deriva el origen `esquema://host[:puerto]` de `UMAMI_TRACKER_URL` y solo con ambos valores válidos lo añade a `script-src` y `connect-src`. Con OFF la política no tiene orígenes de terceros.

## Tracker que inyecta el portfolio

El front añade el `<script>` en tiempo de ejecución (`web/src/lib/analytics.ts`, `trackerAttributes`) con:

| Atributo | Valor |
|---|---|
| `data-website-id` | `UMAMI_WEBSITE_ID` |
| `data-domains` | `lucianogonzalez.dev` (solo corre en ese hostname) |
| `data-do-not-track` | `true` (respeta DNT; no es una solución de consentimiento) |
| `data-exclude-search` | `true` (la query no se guarda) |
| `data-exclude-hash` | `true` (el hash no se guarda ni genera pageviews) |

Más el marcador propio `data-portfolio-analytics="umami"` (evita montarlo dos veces). Deliberadamente ausentes: `data-performance`, `data-errors`, `data-auto-track`.

## Contrato de pageviews

- Un pageview por navegación de documento (carga, recarga, Atrás/Adelante entre documentos), con la ruta sin query ni hash (`/`, `/en`; `/es` redirige con 308 a `/`).
- Las navegaciones solo-hash (enlaces a secciones, menú móvil) no generan pageview.
- No hay `umami.track()` manual de pageviews.

## Eventos

Cuatro eventos fijos, sin propiedades, definidos en `web/src/lib/analytics-events.ts` y aplicados con `data-umami-event` (usos: `grep data-umami-event web/src`): `cv-download`, `email-click`, `linkedin-click`, `github-click`. Un clic real genera exactamente un evento.

## Pruebas del contrato contra cualquier Umami compatible

Los specs `web/e2e/analytics-ingestion.spec.ts` y `web/e2e/analytics-matrix.spec.ts` (config `web/playwright.umami.config.ts`, script `pnpm e2e:umami`) prueban este contrato contra un Umami real y no están en la configuración por defecto ni en CI. Se parametrizan solo por entorno:

| Variable | Uso |
|---|---|
| `UMAMI_E2E=1` | Obligatoria. |
| `UMAMI_E2E_MODE=off` | Solo el contrato OFF (portfolio arrancado sin valores válidos). |
| `E2E_SITE_URL` | Obligatoria con `UMAMI_E2E=1` (sin valor por defecto). Origen del portfolio (`https://lucianogonzalez.dev:<puerto>`); el de Umami se deriva con el host `analytics.lucianogonzalez.dev`. |
| `UMAMI_WEBSITE_ID` | UUID del sitio desechable. |
| `UMAMI_DB_CMD` | Comando `psql` que lee SQL por stdin contra la base de Umami (acopla a las tablas `website_event` y `event_data` de Umami 3.5.x). |
| `UMAMI_ADMIN_PASSWORD` | Opcional; activa las comprobaciones de Realtime, API y Goals. |

Evidencia y detalles del navegador de prueba: `docs/testing/V1_UMAMI_LOCAL.md`. Cómo levantar un proveedor local desechable: repositorio privado de infraestructura.

## Comprobación del lado del portfolio tras activar la analítica

Desde un navegador normal (DNT desactivado):

1. `GET /runtime-config.json` devuelve `200` con `umami.trackerUrl` y `umami.websiteId`; el `<script>` lleva los cinco atributos de la tabla y el marcador.
2. Abrir `/` y `/en`: un pageview cada uno, sin query ni hash.
3. Un clic en cada enlace (CV, GitHub, LinkedIn, correo): un evento por clic, nombre exacto, sin propiedades.
4. Quitar una de las dos variables y reiniciar `web`: `/runtime-config.json` vuelve a `{}` y desaparece el `<script>`.
