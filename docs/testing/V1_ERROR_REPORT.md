# V1 — Informe de errores y hallazgos

Informe formal de defectos y hallazgos de las Fases B, C y D del hito v1.0.0. Rama `feat/v1.0.0-release-readiness`. Se registra solo lo verificado; ninguna decisión de producto se tomó en nombre de Luciano.

**Estados usados.** `Corregido` (con commit), `Abierto - pendiente de decisión de Luciano` (reproducible o medido, sin corregir a propósito) y `Abierto - pendiente de aceptación de Luciano` (limitación conocida y razonada que Luciano aún no aceptó explícitamente). Luciano decidió de forma explícita: las aprobaciones manuales de las Fases A, B y C, la revisión manual de la Fase D (A "Listo", B-H "Funciona", 2026-12-10), la apertura de la política de confidencialidad (2026-12-09), los hallazgos P-1, P-2, A-1, A-2 y F-1 y la aceptación de L-1 y L-2 (2026-12-10; ver `docs/testing/V1_PHASE_C.md` sección 6.1). Siguen abiertos solo los marcados `Abierto`.

**Severidad.** Alta (impide un requisito o expone datos), Media (incumple una regla de `AGENTS.md` o degrada la experiencia de forma medible), Baja (observación, riesgo acotado o mejora).

## 1. Hallazgos de la Fase C (estado al 2026-12-11)

| ID | Severidad | Estado | Descripción | Evidencia | Opciones / seguimiento |
| --- | --- | --- | --- | --- | --- |
| F-1 | Media (provisoria) | Cerrado - aceptado por Luciano. Verificado visualmente por Luciano el 2026-12-10: "Se ve bien, no hace falta un cambio." Se conserva la medición de 2,5:1 como historia; sin cambio de código. | Contraste de peor caso 2,5:1 en el texto del beat 3 sobre halos de estrellas, en móvil a ~80 % de scroll (posible fallo de WCAG 1.4.3 en píxeles aislados). En escritorio el peor caso es 5,0:1. | Muestreo de píxeles en `docs/testing/V1_ACCESSIBILITY.md` secciones 4.1 y 5. axe no puede evaluar texto sobre video/canvas/SVG (`incomplete`). El impacto real (cuántos glifos quedan sobre un halo) no se midió. | (a) sombra de texto o velo suave tras el texto del beat 3; (b) reducir la opacidad de las estrellas bajo la columna de texto; (c) aceptarlo como excepción documentada. Decidir mirando el beat 3 en un teléfono, en ambos temas. |
| A-1 | Media | Corregido por desactivación (F2); implementación correcta diferida a v1.0.1 | El camino WebCodecs (banco de frames en canvas) nunca funciona: `buildFrameBank` (`web/src/useVideoScrub.ts`) valida `isConfigSupported` pero nunca llama a `decoder.configure()`; `decode()` lanza `InvalidStateError` y la escena usa siempre `video.currentTime`. Además, `startBank` hace `fetch(videoSrc)` completo del MP4 para ese banco: el video se pide dos veces. | Chromium 159: canvas en opacidad 0 tras 8 s. Descarga doble (C8, `V1_PERFORMANCE.md`): el MP4 se pidió dos veces en 24 de 24 ejecuciones; la segunda transferencia fue de 2,33 MB en 12/24 y de 473 B en 12/24 (carrera de caché). El MP4 se sirve con `ETag` y `Last-Modified` pero sin `Cache-Control`. Anterior a este hito (ya en `v0.9.2`). | (a) llamar a `configure()` y validar el camino completo (visible, afecta memoria/mezcla/LRU); (b) retirar o diferir el banco hasta confirmar soporte; (c) reutilizar la respuesta del `<video>`; (d) añadir `Cache-Control` al MP4. Las aserciones de hash de canvas de `motion.spec.ts` son código muerto hasta decidirlo. **Resolución (decisión de Luciano):** el banco de frames queda desactivado en v1.0.0 con la constante `FRAME_BANK_ENABLED = false` (`useVideoScrub.ts`); la escena usa solo `video.currentTime` (resultado visual idéntico al aprobado), ya no hay segunda descarga del MP4 y `mp4box` solo se importa dinámicamente tras el flag (chunk aparte, no se pide). Se añadió `Cache-Control: public, max-age=86400` a `/media/*` en `infra/docker/web/Caddyfile` (nombres sin hash) con 2 comprobaciones nuevas en el humo (161 -> 163). La implementación correcta de WebCodecs (falta `decoder.configure(config)`) queda diferida a v1.0.1. |
| A-2 | Media | Corregido (F3) | El bucle `requestAnimationFrame` de `useVideoScrub` nunca se detiene: ~61 callbacks/s en Chromium con la escena quieta (también con `prefers-reduced-motion`), 88-100/s en Firefox, 3-6/s en WebKit headless. Sin manejo de `visibilitychange`. | `motion.spec.ts`: la prueba de reposo solo acota (<= 130/s) y registra; el requisito deseado (<= 5/s tras asentarse, sin rAF oculta) está como dos `test.fixme`. `AGENTS.md` pide no animar innecesariamente en pestañas en segundo plano; el navegador suele pausar rAF por su cuenta, pero la aplicación no lo garantiza. | Pausar el bucle cuando el scroll se asienta y con la pestaña oculta. Decisión de diseño. **Resolución (decisión de Luciano):** el bucle ya no es permanente. `useVideoScrub` usa un controlador bajo demanda (`web/src/lib/frame-loop.ts`): pide el siguiente fotograma solo mientras la interpolación no llegó al objetivo; el fotograma de asentamiento sí se renderiza. Se despierta con `scroll`, `resize`/`orientationchange`, `loadedmetadata`, `seeked`, `visibilitychange` (visible) y al entrar la pista en el viewport (`IntersectionObserver`); se cancela con `document.hidden` y fuera del viewport (la posición salta al objetivo sin fotogramas intermedios) y se libera al desmontar. Medición tras el cambio: 0 callbacks/s en reposo en los cinco proyectos, 0/s con el estado oculto simulado. Los dos `test.fixme` ahora son pruebas reales. |
| P-1 | Baja | Corregido (F4): decisión de Luciano, `/runtime-config.json` responde `200` con `{}` y `no-store` con la analítica apagada; consola limpia. El smoke pasó de 163 a 165 comprobaciones (2 nuevas: `200` y `Content-Type: application/json`) | `/runtime-config.json` responde 404 por contrato cuando la analítica está apagada, y el navegador registra un error de consola en cada carga de página. | Hallazgo de C5 (`web/e2e/runtime/*.spec.ts`); `V1_PERFORMANCE.md`: "El 404 de consola es `/runtime-config.json` (analítica apagada, comportamiento esperado)". | Servir siempre un JSON mínimo (`{}`) o aceptar el ruido y documentarlo. Cambia el contrato de runtime-config. |
| P-2 | Media | Corrección de código CORREGIDA (F1); verificación de IP real pendiente como requisito obligatorio de lanzamiento para operaciones | El limitador de la API pública es de 60 peticiones por minuto por IP y cada carga de página hace 6 peticiones a la API: unas 10 cargas por minuto desde una misma IP provocan 429. Tras Cloudflare, la IP vista por Laravel puede ser la del borde (ver el aviso de `docs/DEPLOYMENT.md`), lo que agruparía a visitantes distintos en un mismo contador. | Hallazgo de C5; `ApiVersionTest` (ahora 301.ª petición: 429) y `PublicApiRateLimitKeyingTest` (contadores por IP). Medido, no hay prueba de 429 de extremo a extremo bajo tráfico real. | Hecho: límite subido a 300/min por IP. Pendiente (operaciones, antes del go-live): confirmar que la IP real del cliente llega a Laravel, según la checklist obligatoria de `docs/DEPLOYMENT.md`. |
| L-1 | Baja | Aceptado por Luciano (2026-12-10); la mejora a nivel 5 queda como deuda posterior a v1.0.0 | Larastan solo a nivel 1. En nivel 5 hay 295 hallazgos (sobre todo tipado genérico de `Model` en Filament y helpers de migraciones); en nivel 2, 106. | Decisión de C3; `phpstan.neon` `level: 1`, 0 errores. | Se queda por debajo del nivel 5 objetivo de la especificación §4.6 (razonado como impracticable en C3). Costo: gate estático más débil (sin detección de métodos indefinidos). Revisar después de v1.0.0. No se afirma un nivel superior. |
| L-2 | Baja | Aceptado por Luciano (2026-12-10) | Firefox, WebKit y `mobile-webkit` no corren en CI (solo `chromium` y `mobile-chromium`) para acotar el tiempo de CI; son solo locales. WebKit de Playwright en Windows no es Safari. | `.github/workflows/ci.yml` (corre en GitHub: ejecuciones verdes en GitHub, p. ej. `48544754978` (b809be8), `48572166846`, `48671876071` y `48877409340` (f5dd395, 6/6 trabajos)). | Safari/iPhone, Chrome Android y Firefox reales: verificación manual. |
| L-3 | Media | Abierto (informativo; F-1 cerrado por aceptación visual de Luciano) | El contraste a nivel de píxel de la escena no se verifica en CI; solo los pares de tokens (`web/src/lib/contrast.test.ts`) y axe sobre el DOM evaluable. | `V1_ACCESSIBILITY.md` sección 7. | CI sigue sin verificar el contraste de píxeles de la escena; se acepta como límite conocido. |

## 2. Hallazgos de la Fase B (revisión de seguridad independiente, Opus)

Fuente: `.superpowers/sdd/2026-12-08-v1.0.0-release-readiness/phase-B-opus-review.md` (carpeta ignorada por Git; veredicto 0 BLOCKER, 3 REQUIRED, 12 OPTIONAL). Los tres REQUIRED se corrigieron y se re-revisaron.

### 2.1 REQUIRED (corregidos)

| ID | Severidad | Estado | Descripción | Corrección |
| --- | --- | --- | --- | --- |
| R1 | Media | Corregido (`b9713da`) | Los artefactos de `backup.sh` se escribían con el umask por defecto (legibles por otros usuarios del VPS compartido). | `umask 077` y comprobación en `backup-restore-test.sh`. Salvedad: la rama que verifica los permisos reales no se pudo ejercer en Windows (queda un fallback estático). |
| R2 | Baja | Corregido (`7661e53`) | La casilla 16 del checklist de seguridad (ocultar información interna en errores) estaba "Cubierto", pero las páginas de error generadas por Apache revelaban servidor y versión. | `ServerTokens`/`ServerSignature`/`TraceEnable` en la imagen de la API y comprobaciones de humo (humo 161/0). |
| R3 | Baja | Corregido (`eb02787`) | `docs/ARCHITECTURE.md` remitía a una recomendación de HSTS ausente en `docs/DEPLOYMENT.md`. | Sección de HSTS en el borde añadida a `docs/DEPLOYMENT.md`. |

### 2.2 OPTIONAL (12; no corregidos, a criterio de Luciano)

| ID | Tema | Riesgo en una línea | Estado |
| --- | --- | --- | --- |
| O1 | `restore.sh` confía por completo en el contenido del backup (el MANIFEST es integridad, no autenticidad; tar y SQL se aplican sin filtrar) | Requiere escritura en el almacén de backups, que controla operaciones | Abierto - pendiente de decisión de Luciano |
| O2 | Un 404 bajo `/assets/*` sale con `Cache-Control: public, max-age=31536000, immutable` | Un 404 podría cachearse un año ante una carrera de despliegue | Abierto - pendiente de decisión de Luciano |
| O3 | La CSP del frontend queda vacía si se evita el entrypoint (falla abierta) | Solo si un override de operaciones reemplaza `entrypoint` | Abierto - pendiente de decisión de Luciano |
| O4 | El entrypoint de analítica acepta URLs `http://` del tracker | El navegador lo bloquea por contenido mixto; la analítica deja de funcionar en silencio | Abierto - pendiente de decisión de Luciano |
| O5 | `frame-ancestors` no está en todas las respuestas del gateway como dice la especificación §4.3 | `X-Frame-Options: DENY` sí está en todas, así que el marco queda protegido | Abierto - pendiente de decisión de Luciano |
| O6 | La CSP de admin podría llevar `form-action 'self'` | Defensa en profundidad; verificar con el flujo de admin | Abierto - pendiente de decisión de Luciano |
| O7 | Mayores antiguas (guzzle, psr7, promises, uri-template, brick/math) fijadas solo por el lock | Un `composer update` podría subirlas; documentado como riesgo residual | Abierto - pendiente de decisión de Luciano |
| O8 | El job `security` de CI es más débil que la evidencia local (gitleaks sin `--log-opts=--all`, `pnpm audit` solo `high`, imágenes y acciones por tag) | La evidencia local de esta corrida sí usó el historial completo | Abierto - pendiente de decisión de Luciano |
| O9 | `CONFIDENTIALITY_REVIEW.md` cita los nombres que señala | Ahora la política de confidencialidad se abrió (`622975f`, `29d7811`); riesgo bajo | Abierto - pendiente de decisión de Luciano |
| O10 | La comprobación de desmontaje de `backup-restore-test.sh` pasa aunque queden contenedores (filtros de etiqueta combinados con AND) | La prueba de backup puede dar falso verde en ese paso | Abierto - pendiente de decisión de Luciano |
| O11 | Laravel construye redirecciones a partir de la cabecera `Host` arbitraria (preexistente) | En producción el Caddy global solo enruta el host propio; defensa en profundidad con `trustHosts()` | Abierto - pendiente de decisión de Luciano |
| O12 | El cuerpo del 500 de la API no usa el sobre de error de la API (`{"message":"Server Error"}`) | Nada se filtra; inconsistencia de contrato, documentada | Abierto - pendiente de decisión de Luciano |

## 3. Diferimientos menores registrados durante las revisiones (los que importan al usuario)

Registrados en el libro de tareas (`progress.md`, ignorado por Git); nada de esto es un defecto reproducible.

| Origen | Resumen | Estado |
| --- | --- | --- |
| B1 | `composer.json` declara `php ^8.3` pero Symfony 8.2 exige >= 8.4.1 (el runtime es 8.5); los topes de las mayores no están en `composer.json` (ver O7) | Abierto, menor |
| B6 | El puerto de cinco dígitos con ceros a la izquierda (`:08080`) se normaliza sin ceros en la CSP de analítica | Abierto, menor |
| B12 | Endurecimiento de enlaces simbólicos en tar de `restore.sh`; el modo `chmod 700` sobre un directorio de salida preexistente; una prueba de truncado/bloqueo solo comprueba salida distinta de cero | Abierto, menor |
| B13 / B10 | Acentos del español inconsistentes en `FILE_SECURITY.md` y otros documentos de seguridad | Abierto, menor |
| C4 | Sin prueba de cuerpo 200 mal formado; la prueba del foco del diálogo es débil si el foco nunca se mueve; solo botones en WebKit | Abierto, menor |
| C5 | El fixture runtime no incluye un proyecto en borrador: la comprobación de fuga de borradores en E2E es solo de nombres de campo (el backend sí lo cubre con `PublicApiDraftExclusionTest`); sin prueba de 429 extremo a extremo (ver P-2) | Abierto, menor |
| C10 | La caché de Playwright en el runner no se probó; el primer push cambió los runners a `ubuntu-24.04` (`b3c7c2c`) y la CI corre verde en GitHub | Cerrado en lo funcional (CI verde); el efecto de la caché de Playwright no se midió |

## 4. Defectos hallados y corregidos durante las rondas de revisión

Todos se corrigieron antes de cerrar su tarea (los commits están en `git log`).

| Ronda | Defecto | Severidad | Corrección |
| --- | --- | --- | --- |
| B1 | Mayores transitivas (guzzle, psr7, promises, uri-template, brick/math) subían por la actualización de seguridad | Media | `8fa1cf7` |
| B6 | Un LF/CR en la configuración de analítica podía inyectar una cabecera CSP | Alta | `1007ba8`, `002de0b` |
| B8 | El comando de rotación de contraseña de admin tenía pruebas débiles y mutaciones sobrevivientes (bloqueo, política) | Media | `d60c92b` |
| B11 | La semilla sintética podía pisar un perfil o sitio en borrador reales | Media | `69f888c` |
| B12 | `restore.sh`/`backup.sh` borraban antes de verificar y los guardas fallaban abiertos | Alta | `3efa435` |
| B13 | Pruebas vacuas de contraseña en logs y sobreafirmación del checklist | Media | `01c082f`, `9f6afa1` |
| C1 | Dependencias de hooks incorrectas (`exhaustive-deps`) en `App.tsx` | Baja | `5b31873` |
| C4 | La prueba de movimiento reducido no era falsable | Media | `05980b9` |
| C5 | Comprobaciones de login genérico y de sitemap/robots vacuas o con condiciones de carrera; flake de subida de galería en Firefox | Media | `1f90b94` |
| C6 | El contraste 2,5:1 de halos se descartó como decorativo; el contraste de escena no estaba gateado | Media | `7f81b9f`, `a230e33` |
| C7 | Título sin cota real, tope de rAF que no podía fallar y fila de la matriz en "OK" en vez de "Parcial" | Media | `77a6925` |
| C9 | Brechas de pruebas de backend (CORS, rate limit por IP, borradores por endpoint, migraciones desde cero) | Media | `b74a6fc` |

No se encontraron defectos de aplicación nuevos durante la regresión final de C11 (ver `docs/testing/V1_PHASE_C.md`).

## 5. Defectos hallados en la Fase D

| ID | Severidad | Estado | Descripción | Evidencia | Corrección |
| --- | --- | --- | --- | --- | --- |
| D-1 | Alta | Corregido (commit `fix(api): stop rate-limiter cache contention from failing concurrent requests`) | Al volver a cargar la página desde una misma IP después de más de un minuto, algunas de las 6 llamadas paralelas a `/api/v1` respondían HTTP 500: el contador del limitador (`CACHE_STORE=database`) había expirado y los `insert ignore into cache` concurrentes sobre la misma clave entraban en deadlock en InnoDB (1213). Un visitante real podía ver una sección fallida. La Fase C no lo veía porque cada prueba usaba otra IP. | D2: 20 deadlocks en unas 15 cargas desde una IP. Reproducido en una pila desechable con los contadores envejecidos: 66/240 (12 paralelas) y 79/300 (30 paralelas) respuestas 500. `RateLimiterStoreConcurrencyTest` (40 rondas deterministas: contador vencido y 10 procesos liberados a la vez) falló con el almacén `database` sin reintento en 12 de 12 ejecuciones (35 a 70 golpes fallidos de 400 por ejecución) y pasó con `limiter` en 10 de 10. | Almacén `limiter` (`App\Support\DeadlockRetryingDatabaseStore`: misma tabla, reemite los deadlocks), fijado con `CACHE_LIMITER_STORE=limiter` en `compose.production.yaml`. Después: 0/240, 0/300 y 0/300 con los contadores envejecidos, 0/600 en 100 cargas con expiración natural y 0 errores en el log. Se añadieron `infra/validation/limiter-burst.sh` y una comprobación de ráfaga paralela en el smoke (165 -> 166). |

## 6. Decisiones de Luciano del 2026-12-13

Palabras de Luciano: "1. los dejamos como post 2. agregalo 3. dejemoslo como deuda".

- **Sanitización (Fase 9, sin suite dedicada de sanitización de HTML):** aceptada como deuda posterior a v1.0.0. Estado: Aceptado por Luciano (2026-12-13); la prueba no existe.
- **Opcionales de la revisión de seguridad O1 a O12** (sección 2.2): quedan como deuda registrada posterior a v1.0.0, aceptados por Luciano (2026-12-13). Donde la tabla dice "Abierto - pendiente de decisión de Luciano", léase: decidido, queda como deuda posterior.
- **Diferimientos menores B6, B12, B13, C4 y C5** (sección 3): igual, deuda registrada posterior a v1.0.0, aceptada por Luciano (2026-12-13). El menor de B1 y el de C10 no se mencionaron en esa decisión y conservan su estado.
- Se autorizó además completar en `AGENTS.md` la excepción a la regla de no publicar datos confidenciales del empleador o clientes cuando Luciano decide divulgarlos explícitamente (alineada con `docs/PROJECT.md`).
- **Aprobación final de la release candidate: todavía NO la dio Luciano.**
