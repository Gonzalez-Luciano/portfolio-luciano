# V1 — Fase C: regresión final y QA

Resumen de la Fase C (QA y calidad: oxlint, Pint, Larastan, E2E, accesibilidad, animaciones, rendimiento, backend, CI) y de la regresión completa de la tarea C11. Rama `feat/v1.0.0-release-readiness`. Los veredictos manuales los completa Luciano: **ninguna casilla manual se rellenó aquí**.

Documentos relacionados: `docs/testing/V1_QA_MATRIX.md` (matriz completa), `docs/testing/V1_ERROR_REPORT.md` (defectos y hallazgos), `docs/testing/V1_ACCESSIBILITY.md`, `docs/testing/V1_PERFORMANCE.md`.

## 1. Qué incluyó la Fase C

| Tarea | Resultado |
| --- | --- |
| C1 | oxlint con `--deny-warnings` (hallazgos 7 a 0; 2 reglas desactivadas con motivo) |
| C2 | Laravel Pint (preset laravel) obligatorio |
| C3 | Larastan **nivel 1** (decisión explícita; el nivel 5 daba 295 hallazgos) |
| C4 | Playwright con API simulada: matriz de estados en 5 proyectos |
| C5 | E2E contra el runtime de producción local (público y admin) |
| C6 | axe-core WCAG 2.2 AA y puerta de contraste de tokens (Vitest) |
| C7 | Matriz de animación de la escena de scroll |
| C8 | Mediciones de rendimiento |
| C9 | Brechas de QA del backend cerradas |
| C10 | Definición del CI (definida, **no ejecutada en GitHub**: push pendiente) |
| C11 | Esta regresión completa y los informes |

## 2. Regresión final de C11: comandos y resultados

Todas las corridas se hicieron sobre `HEAD 0778172` (más los documentos de esta tarea) en Windows con Docker Desktop. Resultado: **todo PASS**.

| # | Comando | Resultado |
| --- | --- | --- |
| 1 | `cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck && pnpm test:run && pnpm build && pnpm verify:build -- --require-social` | PASS. Vitest: 26 archivos, 132 pruebas |
| 2a | `pnpm exec playwright test e2e/states.spec.ts e2e/a11y.spec.ts e2e/motion.spec.ts --project=chromium` | 117 OK, 10 omitidas, 0 fallos |
| 2b | idem `--project=firefox` | 114 OK, 13 omitidas, 0 fallos |
| 2c | idem `--project=webkit` | 112 OK, 15 omitidas, 0 fallos |
| 2d | idem `--project=mobile-chromium` | 121 OK, 6 omitidas, 0 fallos |
| 2e | idem `--project=mobile-webkit` | 118 OK, 9 omitidas, 0 fallos |
| 3a | `node infra/validation/validate-repository.mjs` | PASS ("Repository and environment contract pass") |
| 3b | `bash infra/validation/test-web-entrypoint.sh` | PASS, 30 pasadas, 0 fallos |
| 3c | `docker compose -f compose.production.yaml config --quiet` y `-f compose.yaml config --quiet` | PASS ambos (con valores de ejemplo) |
| 3d | `caddy validate` (imagen `caddy:2.11.9-alpine`) de `Caddyfile.production`, `Caddyfile` y `infra/docker/web/Caddyfile` | PASS x3 |
| 3e | actionlint 1.7.12 (Docker) sobre `.github/workflows` | PASS (salida 0) |
| 4a | `cd api && composer audit --locked` | PASS, sin avisos |
| 4b | `cd web && pnpm audit` | PASS, sin vulnerabilidades conocidas |
| 4c | gitleaks `v8.30.1` (imagen fijada) sobre el historial del repositorio principal, `--log-opts=--all --redact` | PASS, 296 commits escaneados, sin filtraciones |
| 5 | Backend en el perfil `test`: `composer install`, `vendor/bin/pint --test`, `vendor/bin/phpstan analyse` (nivel 1), `php artisan test` | PASS. Pint: 265 archivos sin incidencias; Larastan nivel 1: 0 errores; suite: 742 pruebas OK, 4468 aserciones, 798 s |
| 6a | Runtime de producción desde los Dockerfiles reales (proyecto `portfolio-v1-phase-c`, loopback `28000`): `up -d --build --wait`, migraciones como `www-data`, `infra/validation/seed-synthetic.sh`, `infra/validation/smoke-production.sh http://127.0.0.1:28000` | PASS, humo: 161 pasadas, 0 fallos |
| 6b | `bash infra/validation/e2e-runtime.sh` (pila propia `portfolio-v1-e2e` en el puerto 28300, destruida al terminar) | PASS: 104 pruebas, 0 omitidas, 0 fallos (88 de public y admin + 16 de a11y runtime; chromium, firefox, webkit, mobile-chromium) |

Notas honestas de la corrida: las pruebas omitidas son deliberadas (por ejemplo, CPU throttling solo en Chromium de escritorio, rotación y touch solo en móviles, Tab por enlaces en WebKit, `test.fixme` de A-2). La primera invocación del backend falló por no tener instalado `vendor` en el volumen del contenedor de pruebas (no por un defecto) y se repitió con `composer install` previo. El puerto 8000 no se tocó; la corrida E2E del runtime no se hizo sobre la pila `portfolio-v1-phase-c` sino sobre su propia pila desechable.

Limitaciones que siguen vigentes (detalle en `V1_QA_MATRIX.md` y `V1_ERROR_REPORT.md`): WebKit de Playwright en Windows no es Safari; Firefox no registra recursos fallidos; el contraste a nivel de píxel de la escena no se verifica en CI (F-1); el camino WebCodecs está inactivo (A-1); el bucle rAF nunca se detiene (A-2); Larastan solo en nivel 1; Firefox/WebKit no están en CI.

## 3. Dónde probar (pila local para Luciano)

- URL: `http://127.0.0.1:28000/` (español) y `http://127.0.0.1:28000/en` (inglés). Administración: `http://127.0.0.1:28000/admin/login`.
- Es el runtime de producción local (imágenes construidas desde los Dockerfiles reales) con contenido **sintético** y un administrador **desechable** (`admin@example.test`). La contraseña está solo en un archivo temporal fuera del repositorio (ver el informe de la tarea); no se escribe en el repositorio.
- Solo loopback: no se puede abrir desde un teléfono real de la misma red; para móvil usar las herramientas del navegador (emulación) y registrar esa limitación.
- Cookies seguras: la cookie de sesión de administración es `Secure` y funciona en `http://127.0.0.1` en Chromium y Firefox; Safari puede rechazarla en HTTP.
- Desmontaje tras la aprobación: `docker compose -p portfolio-v1-phase-c --env-file <archivo env temporal> -f compose.production.yaml down -v`.

## 4. Lista de verificación manual para Luciano (columnas de veredicto vacías)

No se rellenó ninguna celda de resultado.

| # | Verificación | Cómo | Escritorio | Móvil (emulado/real) | ES | EN | Claro | Oscuro | Veredicto | Notas |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Carga y aspecto general | Abrir `/` y `/en`; foto, titular y secciones visibles | | | | | | | | |
| 2 | Cambio de idioma | Alternar ES/EN desde la cabecera; la URL, `lang` y el texto cambian | | | | | | | | |
| 3 | Cambio de tema | Alternar claro/oscuro; persiste al recargar | | | | | | | | |
| 4 | Navegación | Cada enlace del menú llega a su sección; el menú móvil abre, atrapa foco y cierra con Escape | | | | | | | | |
| 5 | Animación con ratón | Rueda del ratón recorre la escena de los tres beats sin saltos ni bloqueos | | | | | | | | |
| 6 | Animación con touchpad | Desplazamiento continuo fino | | | | | | | | |
| 7 | Animación con teclado | PageDown, Espacio, flechas, Inicio y Fin | | | | | | | | |
| 8 | Movimiento reducido (ajuste del sistema operativo) | Activar "reducir animaciones" del SO y recargar; el contenido sigue legible y completo | | | | | | | | |
| 9 | Transiciones entre beats 1-3 (A-1) | Mirar las transiciones; informar si hay parpadeo o saltos. La escena siempre usa el camino `video.currentTime` (el banco WebCodecs está inactivo) | | | | | | | | |
| 10 | F-1: beat 3 en un teléfono a ~80 % de scroll | En viewport móvil, ¿el texto es cómodamente legible con los halos de estrellas detrás? En claro y en oscuro | | | | | | | | |
| 11 | Descarga del CV | El botón descarga el PDF correcto por idioma | | | | | | | | |
| 12 | Enlaces de contacto | LinkedIn, GitHub y correo abren el destino correcto | | | | | | | | |
| 13 | Proyectos, experiencia y casos | Contenido sintético coherente; sin proyectos publicados la sección se comporta bien | | | | | | | | |
| 14 | Admin: inicio y cierre de sesión | Entrar a `/admin/login` con el administrador desechable y salir | | | | | | | | |
| 15 | Calidad visual general | Impresión global de tipografía, espaciado, contraste y fluidez | | | | | | | | |
| 16 | Lista manual de accesibilidad | Completar la sección 8 de `docs/testing/V1_ACCESSIBILITY.md` (teclado, foco, zoom, reflow, lector de pantalla, y las filas 13-15: foco no oculto 2.4.11, espaciado de texto 1.4.12, tamaño de objetivo 2.5.8) | | | | | | | | |
| 17 | Filas manuales de la matriz | Completar la columna "Evidencia manual de Luciano" de `docs/testing/V1_QA_MATRIX.md` (touch real, touchpad real, rotación física, dispositivo de gama baja, Safari/iPhone, Chrome Android) | | | | | | | | |

## 5. Estado del hito

Gate de la Fase C: pendiente de la revisión independiente y de la verificación manual de Luciano. Nada se subió a GitHub: el CI está definido pero no ejecutado.
