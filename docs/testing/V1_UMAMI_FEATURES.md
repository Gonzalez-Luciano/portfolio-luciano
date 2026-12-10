# Funciones de Umami 3.5.1 y decisión para el portfolio (v1.0.0, Fase D, D4)

Investigación de las funciones de Umami frente a lo que necesita este portfolio. Fuentes: documentación oficial (`docs.umami.is`: introducción, Goals, tracker configuration) y código de la etiqueta `v3.5.1` de `umami-software/umami` (rutas de API, registro de componentes de Board, esquemas), contrastado con la instancia local instalada. Cómo configurar lo que queda ON: `docs/runbooks/UMAMI.md`.

## Qué son realmente Goals y Boards en 3.5.1

- **Goal**: un reporte guardado de tipo `goal` asociado al sitio (`/api/websites/<id>/goals`), con `parameters: { type: 'path' | 'event', value }`. La conversión es visitantes que alcanzan la acción dividido por visitantes totales del rango (`/goals/stats` devuelve `num` y `total`). La documentación oficial marca la vista maximizada (resumen de conversión, desglose y conversión en el tiempo) como v3.6.0 en adelante, pero la imagen 3.5.1 ya incluye sus endpoints (`/goals/<goalId>/summary`, `/breakdown`, `/chart`, verificados contra el `openapi.json` y `summary` de la instancia local) y las cadenas de interfaz (`Maximize`, `Median time to convert`). Lo que no se comprobó es la vista maximizada en la UI: la sonda sin ventana no encontró un botón "Maximize" en la página de Goals. No se depende de ella; la tarjeta de Goal muestra convertidos/total y porcentaje.
- **Board**: un tablero en filas y columnas (hasta 4 columnas por fila) guardado en `board.parameters.rows[].columns[].component` (`/api/boards`). Tipos `mixed`, `website`, `pixel`, `link` (y `dashboard`, el tablero de inicio). Se comparte con una entidad `Share` aparte (`/api/boards/<id>/shares`); sin shares es privado. Componentes registrados en 3.5.1: Metrics bar, Event metrics bar, Goal, Funnel, Visitors chart, UTM, Realtime metrics bar, Realtime chart, Active users, Revenue metrics bar, Revenue chart, Revenue metrics table, Metrics table (path, URL, entry, exit, title, query, referrer, channel, country, region, city, browser, OS, device, language, screen, UTM, event, hostname), World map, Weekly traffic, Events chart, Event properties y Text.

## Tabla de funciones

| Función | ¿Útil para el portfolio? | Decisión v1.0.0 | Cuándo revisar |
|---|---|---|---|
| Website (sitio, dominio, tracker) | Sí: base de todo | ON | |
| Overview (visitantes, vistas, visitas, rebote, duración, tablas por dimensión) | Sí | ON | |
| Events (eventos personalizados con `data-umami-event`) | Sí: los cuatro clics de contacto | ON, sin propiedades | Si se añaden eventos, definirlos en `analytics-events.ts` primero |
| Goals | Sí: convierten los cuatro eventos en tasa | ON (4 Goals de evento) | Goal de tipo página si se añade una página de destino |
| Boards | Sí: una vista analítica detallada privada | ON (`Portfolio Overview`, privado, 12 componentes) | Si se quiere un tablero distinto por idioma |
| Dashboard personal (`/dashboard`, board `type: dashboard`, `GET/POST /api/dashboard`) | Sí: resumen de inicio con métricas, gráfico, Goals y Realtime | ON (solo el sitio del portfolio) | |
| Preferencias (idioma, zona horaria, formato de hora, rango por defecto) | Sí | Por navegador: `localStorage`, no hay ajuste de servidor | Ver runbook |
| Realtime | Sí, para verificar despliegues y pruebas | ON (sección nativa; en el Dashboard solo `RealtimeActiveUsers` y `RealtimeHeader`, no en el Board) | |
| Funnels | No: no hay flujo multipaso; pageview a CV duplicaría el Goal | OFF | Si aparece un flujo de varios pasos (p. ej. formulario de contacto) |
| Journeys | Poco: sitio de una sola página | OFF | Con tráfico real suficiente y dudas de navegación |
| Cohorts | No: sin identidad de usuario | OFF | Con volumen y comparativas de campañas |
| Segments | No: pocos datos que filtrar | OFF | Con volumen |
| Retention | No: visita casi siempre única | OFF | Si se añade contenido recurrente (blog) |
| Revenue | No: sin ingresos | OFF (sin componentes de Revenue en el Board) | Nunca salvo cambio de producto |
| Links (enlaces cortos con UTM) | Poco: sin campañas | OFF | Si Luciano empieza a publicar enlaces rastreados |
| Pixels | No: sin correo ni destinos sin JS | OFF | Si se necesita medir aperturas fuera del sitio |
| Attribution / UTM | Poco: sin campañas; el tracker ya ignora la query (`data-exclude-search`) | OFF | Si se usa UTM en enlaces propios habría que replantear la exclusión de query |
| Performance (Core Web Vitals, `data-performance`) | Posible: LCP/INP/CLS/FCP/TTFB reales | OFF | Tras medir en producción y decidir RUM; hay que añadir el atributo en el tracker |
| Error tracking (`data-errors`) | Posible, pero añade señales sobre el cliente | OFF | Si hay errores de cliente sin otra visibilidad |
| Replays / Heatmaps | No: privacidad, y exceden lo necesario | OFF (`replayConfig` desactivado, grabador sin cargar) | Solo con decisión expresa sobre privacidad |
| Compartir públicamente (sitio o Board) | No: el panel es privado | OFF | Si se quiere mostrar métricas públicas |
| Teams | No: un solo administrador | OFF | |
| Configuración del tracker | Sí | `data-domains`, `data-do-not-track`, `data-exclude-search`, `data-exclude-hash` ON; `data-performance`, `data-errors`, `data-tag`, `data-distinct-id`, `data-before-send` sin usar | Ver `data-tag` si hay pruebas A/B |

## Límites de lo verificado

La documentación oficial consultada no describe Performance ni Error tracking (aunque 3.5.1 sí incluye las APIs `/performance/*` y `/errors/*`, y la tabla de eventos de error: son funciones reales que quedan OFF) y la página de Boards de `docs.umami.is` no estaba disponible; el contenido de Boards y Goals de arriba proviene del código fuente de la etiqueta 3.5.1 y de la instancia local. Los Goals en Boards sí son representables: el componente `Goal` toma el ID de un Goal guardado.
