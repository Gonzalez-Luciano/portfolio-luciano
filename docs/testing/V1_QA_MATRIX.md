# V1 — Matriz de QA

Esqueleto de la matriz de QA de la Fase 10 del `ROADMAP.md`. Las filas son los ítems de la fase; las columnas separan la **evidencia automatizada** (archivo de prueba / comando / resultado real de esta rama), los **navegadores cubiertos**, la **evidencia manual de Luciano** y el **estado**.

**Reglas de lectura.**

- La columna *Evidencia manual de Luciano* está **vacía a propósito**: la completa Luciano. Ninguna fila manual se marca como superada aquí.
- Estados usados: `Automatizado OK` (hay prueba automatizada que pasa y cubre el ítem), `Parcial` (cubre solo una parte, ver nota), `Manual pendiente` (requiere dispositivo/persona real), `Pendiente (C9)` (lo completa la tarea C9 del backend), `Abierto` (hallazgo sin resolver).
- Navegadores automatizados: proyectos de Playwright `chromium`, `firefox`, `webkit` (escritorio, 1280x800), `mobile-chromium` (Pixel 7) y `mobile-webkit` (iPhone 14).

## Limitaciones generales (honestas)

1. **WebKit de Playwright en Windows no es Safari.** Es el motor WebKit sin la integración de Safari (otro compositor, sin los límites de memoria/video de iOS, sin autoplay/gestos reales). Un resultado verde en `webkit`/`mobile-webkit` **no** prueba Safari ni un iPhone reales.
2. **Firefox no registra recursos fallidos** como errores de consola; la guardia de consola de las pruebas no detecta una imagen o video que falle a cargar en Firefox (sí detecta errores de página y CSP).
3. **No hay gating de contraste a nivel de píxel** sobre la escena (video/canvas/SVG): axe no lo evalúa y CI solo verifica los pares de tokens (`web/src/lib/contrast.test.ts`). Hallazgo F-1 (2,5:1 en el beat 3 sobre halos, móvil): **cerrado por la verificación visual de Luciano el 2026-12-10**, sin cambio de código; el límite de CI sigue (ver `V1_ACCESSIBILITY.md`).
4. **El camino WebCodecs (A-1: aserciones de hash de canvas/banco de frames = código muerto; la escena se verifica solo por el camino `currentTime`).** El camino WebCodecs (banco de frames en canvas) no se ejerce en ningún navegador en la build actual. Ver "Hallazgos de animación" (A-1): `buildFrameBank` nunca llama a `decoder.configure()`, por lo que `decode()` lanza `InvalidStateError`, el hook revierte y la escena usa siempre `video.currentTime`. A-1 se corrigió por desactivación explícita del banco de frames en v1.0.0 (`FRAME_BANK_ENABLED = false`); la implementación correcta de WebCodecs queda diferida a v1.0.1. Todas las pruebas de animación recorren por tanto el camino de respaldo, también en Chromium.
5. **Touch, touchpad y rotación reales son manuales.** Las pruebas simulan: rueda del ratón, deltas pequeños continuos, teclado, eventos táctiles CDP (solo Chromium móvil) y cambios de viewport. No sustituyen un dedo, un touchpad ni un giro físico.
6. Las mediciones de CPU throttling son de un solo equipo de desarrollo (Windows, Chromium de Playwright, headless): son un detector de regresiones catastróficas, no un presupuesto de rendimiento ni una puntuación tipo Lighthouse.

## CI

Definido en `.github/workflows/ci.yml`, **ejecutado en GitHub y verde** (ejecuciones verdes en GitHub, p. ej. `48544754978` (b809be8), `48572166846`, `48671876071` y `48877409340` (f5dd395, 6/6 trabajos)): las suites con API simulada (`states`, `a11y`, `motion`) corren en `chromium` y `mobile-chromium`, y el job `Runtime end-to-end` corre `e2e-runtime.sh --project=chromium` (29 pruebas en local). Firefox, WebKit y mobile-webkit son solo locales para acotar el tiempo de CI. Verificación local de esos mismos comandos (C10): 238 pasadas, 16 omitidas (mocked) y 29 pasadas (runtime). La regresión final de C11 corrió además los cinco proyectos (ver abajo y `docs/testing/V1_PHASE_C.md`).

## Frontend

| Ítem | Evidencia automatizada | Navegadores cubiertos | Evidencia manual de Luciano | Estado |
| --- | --- | --- | --- | --- |
| Lint | `pnpm lint` (oxlint `--deny-warnings`): 0 avisos | n/a | | Automatizado OK |
| Type check | `pnpm typecheck` (`tsc --noEmit` + `tsconfig.e2e.json`): sin errores | n/a | | Automatizado OK |
| Build | `pnpm build` (Vite): OK | n/a | | Automatizado OK |
| Unitarias | `pnpm test:run` (Vitest): 29 archivos, 155 pruebas OK (verificado en el HEAD de la rama; 150 en 28 archivos tras la ola de correcciones de la Fase C, +5 de la Fase D) | n/a | | Automatizado OK |
| Integración (contrato front/API) | `web/src/lib/api.test.ts` (validación en runtime de respuestas) + mocks en `web/e2e/fixtures/api.ts` | n/a | | Automatizado OK |
| E2E con API simulada | `web/e2e/states.spec.ts`: 59 pruebas definidas por proyecto (`--list`); ejecutadas (resto omitidas por diseño): 57 en chromium, firefox y mobile-chromium (2 omitidas) y 55 en webkit y mobile-webkit (4 omitidas: los 2 casos de navegación exclusiva del otro tamaño de viewport, como en los demás, más el control de WebCodecs `states.spec.ts:463` en ES y EN, que se omite porque el WebKit de Playwright no tiene `VideoDecoder`; el orden de Tab por enlaces no se omite: se filtra). Corrida final de C11 de `states` + `a11y` + `motion` juntas (127 definidas por proyecto): chromium 117 OK / 10 omitidas, firefox 114 / 13, webkit 112 / 15, mobile-chromium 121 / 6, mobile-webkit 118 / 9, 0 fallos | chromium, firefox, webkit, mobile-chromium, mobile-webkit | | Automatizado OK |
| E2E contra el runtime de producción | `bash infra/validation/e2e-runtime.sh` (`web/e2e/runtime/*.spec.ts`), corrida de regresión F5 (HEAD b809be8): 108 pruebas OK, 0 fallos (la corrida final de C11 fue de 104: 88 de public y admin + 16 de `a11y-runtime`; las 4 nuevas son de la ola de correcciones); proyectos chromium, firefox, webkit y mobile-chromium (no hay mobile-webkit en el runtime) | chromium, firefox, webkit, mobile-chromium | | Automatizado OK |
| Idioma ES/EN | `states.spec.ts` (rutas `/` y `/en`, cambio de idioma) + `web/src/lib/seo.test.ts` y `web/scripts/verify-build.mjs` (`hreflang`, canónicas) + runtime `public.spec.ts` (sitemap) | los cinco proyectos | | Automatizado OK |
| Tema claro/oscuro | `states.spec.ts` (persistencia y `data-theme`) + `motion.spec.ts` > themes (beats legibles en ambos) | los cinco proyectos | | Automatizado OK |
| Navegación | `states.spec.ts` (nav llega a cada sección, menú móvil, foco, Escape) | los cinco proyectos (Tab por enlaces no aplica a WebKit, que no tabula enlaces por defecto) | | Automatizado OK |
| Contacto (sin formulario) | `states.spec.ts` (enlaces LinkedIn/GitHub/correo) | los cinco proyectos | | Automatizado OK |
| CV | `states.spec.ts` (enlace de descarga por idioma) | los cinco proyectos | | Automatizado OK |
| Proyectos con contenido / sin contenido | `states.spec.ts` (escenarios `full` y `zeroProjects`) | los cinco proyectos | | Automatizado OK |
| API caída / lenta | `states.spec.ts` (`regionFailure`, `structuralFailure`, `slow`, reintento) | los cinco proyectos | | Automatizado OK |
| 404 | runtime `web/e2e/runtime/public.spec.ts` (404 real con la página estática bilingüe, sin tracker y con cabeceras) + `a11y-runtime.spec.ts` + `infra/validation/smoke-production.sh`; `states.spec.ts` no tiene prueba de 404 | chromium, firefox, webkit, mobile-chromium (runtime) | | Automatizado OK |
| Accesibilidad automática | `web/e2e/a11y.spec.ts` (axe-core, WCAG 2.2 A/AA, ES/EN, claro/oscuro, escritorio y móvil): 0 `serious`/`critical`; `web/src/lib/contrast.test.ts` (ratios de tokens); informe `docs/testing/V1_ACCESSIBILITY.md` | chromium, firefox, webkit y móviles según proyecto | | Parcial (texto de la escena no evaluable por axe; F-1 cerrado por Luciano; sin gating de píxeles en CI) |
| Accesibilidad manual (lector de pantalla, zoom, teclado real) | no automatizable | n/a | | Manual pendiente |
| Responsive | `states.spec.ts` + `a11y.spec.ts` por viewport de proyecto + `motion.spec.ts` > resize/rotation (sin desborde horizontal) | los cinco proyectos | | Parcial (sin dispositivos reales) |
| Navegadores | Los cinco proyectos de Playwright (ver limitaciones 1 y 2) | Chromium, Firefox, WebKit (no Safari), emulación Pixel 7 / iPhone 14 | | Parcial (Safari/iPhone, Chrome Android y Firefox reales: manual) |

## Backend

| Ítem | Evidencia automatizada | Navegadores cubiertos | Evidencia manual de Luciano | Estado |
| --- | --- | --- | --- | --- |
| Pruebas unitarias / suite completa | Suite de Laravel: 751 pruebas OK, 5018 aserciones en la Fase D (D-1; 742 en F5, 4468 aserciones en C11; 766 s en C9; 798 s en la regresión final de C11; 729 en `docs/testing/V1_PHASE_B.md` + 13 de C9) | n/a | | Automatizado OK |
| API pública | `Api/V1/PublicApiContractTest` (11), `Api/V1/LocalizedContentApiTest` (6), `ApiVersionTest` (versión, 404/405 y envoltorio de error), `HealthTest` | n/a | | Automatizado OK |
| Autenticación | `Admin/PanelAccessTest` (5: invitado redirigido al login, `is_admin` no asignable en masa), `Admin/AdminAccessHardeningTest` (4: sin registro ni reseteo, logout invalida sesión, login limitado), `Admin/SessionCookieConfigurationTest` (2), `Console/BootstrapAdminTest` (8), `Console/ResetAdminPasswordTest` (10) | n/a | | Automatizado OK |
| Autorización | `Admin/PanelAccessTest` (no administrador: 403), `Admin/FilamentResourceAuthorizationTest` (1, nueva en C9: para los diez recursos, las páginas `index` y `create`, más `edit-profile` y `edit-site-configuration`: los invitados son redirigidos al login y los no administradores reciben 403; solo las páginas `index` de los diez recursos se afirman con 200 para administradores; `create` y las páginas de edición de perfil/sitio no se afirman con 200 para administradores). `Admin/PanelAccessTest` afirma además que el administrador llega al panel, `Domain/EditorialMutationGuardTest` | n/a | | Automatizado OK |
| Publicación | `Domain/PublicationValidatorTest` (19), `Domain/*ActionTest`, `Filament/EditorialActionTest`, `Filament/PublicationReviewPageTest` | n/a | | Automatizado OK |
| Borradores no públicos | `Api/V1/PublicApiDraftExclusionTest` (2 pruebas, 6 casos, nueva en C9: borrador, publicado oculto y publicado visible en profile, site, experiences, work-cases, projects y technologies, en ES y EN), `CvDownloadTest` (borrador y oculto: 404), `Api/V1/PublicApiContractTest` (campos editoriales excluidos). El CHECK de MySQL `*_publication_state_check` impide además un borrador visible | n/a | | Automatizado OK |
| Traducciones | `Domain/PublicationValidatorTest::test_every_bilingual_model_reports_the_missing_locale_with_a_stable_issue` (publicar con una traducción ausente se bloquea, ES y EN), `LocalizedContentApiTest` (el locale de la ruta es la única fuente; locale no soportado: 404 `unsupported_locale`) | n/a | | Automatizado OK |
| Archivos / media | `Assets/UploadSecurityTest` (21), `Assets/AssetLifecycleTest`, `Assets/ProjectGalleryLifecycleTest`, `Media/PublicMediaTest`, `PrivateDiskAccessTest` (4), `CvDownloadTest` (10) | n/a | | Automatizado OK |
| Rate limiting | `ApiVersionTest` (301.ª petición: 429 con `rate_limited` y mensaje exacto), `CvDownloadTest` (31.ª: 429), `Api/V1/PublicApiRateLimitKeyingTest` (2, nueva en C9: contadores independientes por IP en ambos limitadores y cabecera `Retry-After`) | n/a | | Automatizado OK |
| CORS | `Api/V1/PublicApiCorsTest` (3, nueva en C9: preflight desde el origen permitido solo con GET y cabeceras Accept/Content-Type; origen ajeno nunca reflejado ni `*`; preflight POST no permitido; sin `Access-Control-Allow-Credentials`) | n/a | | Automatizado OK |
| Validaciones | `Unit/Support/AdminPasswordPolicyTest`, `Assets/UploadSecurityTest`, `Domain/PublicationValidatorTest` (longitudes, fechas, destinos), pruebas de formularios de `Filament/*ResourceTest` (`assertHasFormErrors`) | n/a | | Automatizado OK |
| Recursos JSON | `Documentation/ApiContractDocumentationTest` (9: `docs/api/PUBLIC_API_V1.md` verificado contra el código), `Api/V1/PublicApiContractTest` (forma exacta, orden, sin campos internos) | n/a | | Automatizado OK |
| Migraciones desde cero | `Database/MigrationsFromEmptyTest` (1, nueva en C9: `migrate:fresh`, segundo `migrate` sin cambios, `migrate:rollback` y `migrate`), `Database/PhaseFourSchemaTest`, `PhaseSixSchemaTest`, `ProjectImageMigrationTest`; toda la suite parte de `migrate:fresh` | n/a | | Automatizado OK |
| Seed | `DatabaseSeederTest` (el seed por defecto no crea cuentas ni contenido), `Database/PortfolioContentSeederTest`, `PhaseSixDraftContentSeederTest`, `Console/ImportInitialPortfolioContentTest` (24: rechaza segunda ejecución, rechaza root y usuario sin propiedad de los medios, siempre borradores, compensa fallos). Nunca se ejecutó contra datos persistentes | n/a | | Automatizado OK |
| Análisis estático | Larastan nivel 1 (`vendor/bin/phpstan analyse`, re-verificado en C11: `[OK] No errors`) | n/a | | Parcial (solo nivel 1: `phpstan.neon` `level: 1`, 0 errores; no se afirma un nivel superior) |
| Formato | Pint (`vendor/bin/pint --test`, preset laravel): 265 archivos sin incidencias (re-verificado en C11) | n/a | | Automatizado OK |

## Animaciones (escena de scroll con video)

Evidencia: `web/e2e/motion.spec.ts` (`cd web && pnpm build && pnpm exec playwright test e2e/motion.spec.ts`). 100 pruebas definidas (`--list`: 20 por proyecto x 5) por corrida completa. Corrida final de C11 (junto con `states` y `a11y`, ver la fila de E2E simulado): 0 fallos en los cinco proyectos. Tras F3 (A-2 corregido) ya no hay `test.fixme` (0, confirmado en F5) y se añadieron 2 pruebas de reposo; el recuento por proyecto F3 es: chromium 18 OK / 2 omitidas, firefox 15 / 5, webkit 15 / 5, mobile-chromium 18 / 2, mobile-webkit 17 / 3 (todas las omisiones son deliberadas, ninguna `fixme`). Las cifras anteriores de este párrafo son históricas (previas a F3). Dos corridas consecutivas anteriores (antes de añadir los 2 `test.fixme` de A-2) dieron: chromium 14 OK / 2 omitidas, firefox 11 / 5, webkit 11 / 5, mobile-chromium 14 / 2, mobile-webkit 13 / 3, 0 fallos. Tras añadir los fixme, la corrida de chromium+firefox dio 25 OK / 11 omitidas (los OK no cambian; cada proyecto suma 2 omitidas por los fixme de A-2). Las omisiones son deliberadas (CPU throttling solo en Chromium de escritorio; `bringToFront` real solo en Chromium; rotación y touch solo en proyectos móviles).

Observables (el progreso de scroll es estado de React y no se expone): opacidad de los tres beats `#top section[aria-hidden]`, clase `text-scene-light` de `header nav` (desde progreso 0,70), y para el frame `video.currentTime` (camino de respaldo; ver limitación 4) o el hash de píxeles del canvas si el banco estuviera activo.

| Ítem | Evidencia automatizada | Navegadores cubiertos | Evidencia manual de Luciano | Estado |
| --- | --- | --- | --- | --- |
| Rueda del ratón | `motion.spec.ts` > fast scroll (deltas grandes) e input modalities (deltas tipo muesca); `preventDefault` en `wheel` espiado: 0 llamadas | chromium, firefox, webkit, mobile-chromium; en mobile-webkit Playwright no soporta `mouse.wheel` y se usa `window.scrollBy` (límite registrado) | | Automatizado OK (rueda real: manual) |
| Touchpad | `motion.spec.ts` > input modalities (60 deltas de 6 px continuos) | igual que rueda | | Manual pendiente (simulado; touchpad real no probado) |
| Touch | `motion.spec.ts` > touch swipe: eventos táctiles CDP `Input.dispatchTouchEvent` (`Input.synthesizeScrollGesture` no hace nada en emulación móvil headless); `touchmove` no se previene | mobile-chromium; mobile-webkit usa `scrollBy` (sin primitiva de swipe en WebKit) | | Manual pendiente (dedo real en iPhone/Android) |
| Teclado | `motion.spec.ts` > input modalities: PageDown, Espacio, ArrowDown, End, Home desplazan la escena; el foco sale de la escena con Tab; teclas de scroll no se previenen | los cinco proyectos | | Automatizado OK |
| Movimiento reducido | `states.spec.ts` (no se construye `VideoDecoder`, canvas apagado) + `motion.spec.ts` > reduced motion (beats legibles en varias posiciones). La prueba MEASUREMENT sigue siendo un tope contra descontrol (<= 130/s); el reposo real (<= 5/s tras asentarse, también con movimiento completo y con la escena fuera del viewport) se asevera en `idle loop (A-2)` | los cinco proyectos | | OK (A-2 corregido en F3: 0 rAF/s en reposo) |
| Pestaña en segundo plano | `motion.spec.ts` > background tab: estado oculto simulado y cambio real de pestaña (Chromium). Ver A-2 | simulado: los cinco; real: chromium, mobile-chromium (en headless la pestaña no queda `hidden`: medición no concluyente) | | Parcial (A-2 corregido: con el estado oculto simulado 0 rAF/s y reanuda al volver; sin medición concluyente en pestaña realmente oculta, el headless no la marca `hidden`) |
| Scroll rápido | `motion.spec.ts` > fast scroll: ráfaga programática y de rueda (sin límite de tiempo asertado; la duración de la ráfaga solo se registra), estado final = posición final (beat 1, nav no clara, frame converge al del tope), sin errores de consola | los cinco proyectos | | Automatizado OK (camino de respaldo; WebKit tarda ~1 s en converger tras una ráfaga) |
| Resize | `motion.spec.ts` > resize: escritorio -> 390x844 -> escritorio, sin desborde horizontal, umbral de nav (0,70) y beats consistentes tras cada cambio | los cinco proyectos | | Automatizado OK |
| Rotación móvil | `motion.spec.ts` > rotation: 390x844 -> 844x390 -> 390x844 (viewport + `orientationchange`) | mobile-chromium, mobile-webkit | | Manual pendiente (giro físico) |
| Bajo rendimiento | `motion.spec.ts` > CPU throttling, solo Chromium: recorrido de la escena en 30 pasos de rueda a 4x y 6x. Medido: 4x scroll 2127-2235 ms, p50 16,7 ms, p95 16,8-33,4 ms, 0-1 long task (máx. 50 ms); 6x scroll 2393-2431 ms, p50 16,7 ms, p95 33,4 ms, 0 long tasks. Cotas blandas: scroll < 20 s, sin errores, p95 < 250 ms a 4x | chromium (escritorio) | | Automatizado OK (solo detecta regresiones catastróficas; dispositivo gama baja real: manual) |
| Modo claro | `motion.spec.ts` > themes: beats 1/2/3 visibles (DOM + opacidad 1 tras estabilizar) | los cinco proyectos | | Parcial (legibilidad de DOM, no contraste de píxel; F-1) |
| Modo oscuro | igual | los cinco proyectos | | Parcial (idem) |
| Assets del video V4 intactos | `motion.spec.ts` > V4 scroll video assets: el servido y el del repositorio coinciden con el tag `v0.9.2` (sha256 `925bd290...bce18` video, `653298dd...7ad` póster; 2.328.248 y 14.012 bytes) | n/a | | Automatizado OK |

### Hallazgos de animación

- **A-1 (defecto reproducible; corregido por desactivación del banco de frames en v1.0.0, WebCodecs correcto diferido a v1.0.1).** Descripción original: `buildFrameBank` (`web/src/useVideoScrub.ts`) crea el `VideoDecoder` y valida `isConfigSupported`, pero nunca llama a `decoder.configure(config)`. `decoder.decode()` lanza `InvalidStateError: Cannot call 'decode' on an unconfigured codec`; el `catch` revierte y la escena queda siempre en el camino `video.currentTime` (el canvas nunca pasa a opacidad 1). Medido en Chromium 159: tras 8 s el canvas sigue en opacidad 0. Una sonda temporal con `decoder.configure(config)` hizo que el canvas se activara, pero habilita un camino de 121 blobs WebP nunca ejercido en producción (memoria, mezcla, LRU), así que se deja la decisión a Luciano. Una prueba de scroll rápido con hash de píxeles ya está lista para el día en que se active; con la sonda pasó la variante programática y falló la variante de rueda (sin investigar, sin cambios en la app).
- **A-2 (corregido en F3).** Antes: `requestAnimationFrame(tick)` ininterrumpido (~61/s Chromium, ~88-100/s Firefox, 3-6/s WebKit con la escena quieta). Ahora el bucle es bajo demanda (`web/src/lib/frame-loop.ts`): 0 callbacks/s en reposo, fuera del viewport y con el estado oculto simulado en los cinco proyectos; despierta con scroll/resize/`seeked`/`visibilitychange`/IntersectionObserver y el fotograma final de asentamiento se renderiza. En headless Chromium un segundo `page` con `bringToFront` sigue sin dejar la primera `hidden` (medición real de pestaña oculta no concluyente).
- **A-3 (observación, no defecto).** En WebKit el seek de `video.currentTime` tras una ráfaga de scroll rápido tarda ~1 s en converger a 0 (mientras `seeking` es verdadero); la prueba espera la convergencia por sondeo.

### Estado de los hallazgos A-1 y A-2

- **A-1** — `decoder.configure()` ausente: el banco de frames nunca se activa (Chromium 159: canvas en opacidad 0 tras 8 s; `decode` lanza `InvalidStateError`). Las aserciones de hash de canvas siguen siendo código inerte mientras el banco de frames esté desactivado (hasta v1.0.1). Corregido por desactivación explícita del banco de frames (WebCodecs correcto diferido a v1.0.1).
- **A-2** — corregido en F3: bucle rAF bajo demanda; 0/s en reposo y con el estado oculto simulado (antes 61/s Chromium, 88-100/s Firefox, 3-6/s WebKit). Los dos `test.fixme` son ahora pruebas reales.

### Falsificabilidad de las pruebas de animación

Mutaciones temporales (revertidas con `git checkout`, árbol limpio) que hicieron fallar las pruebas:

1. Quitar los listeners `resize`/`orientationchange` de `useVideoScrub`: fallan resize y rotación en chromium y mobile-chromium (umbral de nav tras el cambio de viewport).
2. Congelar el avance de frame con `p > 0` en el tick: fallan las dos pruebas de scroll rápido (el frame no converge al del tope).
3. Añadir `preventDefault()` en `wheel` (listener no pasivo): falla la prueba de rueda/touchpad (el scroll nativo no avanza).

## Regresión final (C11)

Resultados completos y comandos en `docs/testing/V1_PHASE_C.md`; defectos y hallazgos en `docs/testing/V1_ERROR_REPORT.md`. Resumen (cifras de C11, actualizadas donde la ola de correcciones las cambió; ver la sección "Ola de correcciones" de V1_PHASE_C.md): Vitest 150 OK (28 archivos, F5); Playwright simulado (`states` + `a11y` + `motion`, 127 definidas por proyecto) 0 fallos en los cinco proyectos; E2E de runtime 108 OK (F5; C11 fue 104); humo de producción 181/0 (Fase E, E2: +15 del grupo de indexación, ver `docs/testing/V1_INDEXATION.md`; Fase D, D-1 fue 166 con la ráfaga paralela desde un cliente; F5 fue 165; C11 fue 161); backend 751 OK (Fase D, D-1; F5 fue 742); Pint, Larastan nivel 1, validador del repositorio, Compose, Caddy, actionlint, `composer audit`, `pnpm audit` y gitleaks (296 commits) sin hallazgos. La columna manual sigue vacía.

## Resumen de estado

- Automatizado OK en frontend: lint, tipos, build, unitarias, E2E simulado y de runtime, i18n, tema, navegación, contacto, CV, proyectos, API caída, 404.
- Parcial: accesibilidad (F-1 cerrado por verificación visual de Luciano el 2026-12-10, sin gating de contraste de píxeles en CI), navegadores (sin Safari/iPhone reales), animaciones de pestaña oculta y claro/oscuro a nivel de píxel.
- Backend: todas las filas Automatizado OK salvo Larastan, que es Parcial (solo nivel 1).
- Manual de Luciano: la columna entera sigue vacía; touch, touchpad, rotación y rendimiento en dispositivo real son manuales.
