# v1.0.0 — Informe de accesibilidad

Fecha de la corrida: 2026-12-09. Rama `feat/v1.0.0-release-readiness`. Resultado global automatizado: **0 violaciones `serious`/`critical`** en todas las combinaciones. Los resultados manuales (sección 7) **no están completados**: los llena Luciano.

## 1. Alcance

- Sitio público (SPA Vite + React) en español (`/`) e inglés (`/en`), tema claro y oscuro, viewport de escritorio (1280x800) y móvil (Pixel 7, 412x915).
- Páginas reales del runtime de producción local (`portfolio-v1-e2e`, contenido sintético): `/`, `/en`, la página 404 estática y `/admin/login` (Filament).
- Fuera de alcance de la automatización: lectores de pantalla, zoom del navegador, preferencias del sistema operativo y juicio de orden de lectura (ver sección 7).

## 2. Herramientas y versiones

| Herramienta | Versión | Uso |
|---|---|---|
| `@axe-core/playwright` | 4.14.1 (fijada exacta) | Motor axe-core con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` |
| `@playwright/test` | 1.65.2 | Chromium, mobile-chromium (Pixel 7) y Firefox |
| Script de contraste | `node` (fórmula WCAG 2.x de luminancia relativa) | Contraste de los tokens de la escena |

Suites: `web/e2e/a11y.spec.ts` (API simulada; `pnpm build` y `pnpm exec playwright test e2e/a11y.spec.ts`) y `web/e2e/runtime/a11y-runtime.spec.ts` (`bash infra/validation/e2e-runtime.sh e2e/runtime/a11y-runtime.spec.ts`). Los hallazgos se registran en `web/test-results/a11y-findings.jsonl` (ignorado por Git). Criterio: `serious` o `critical` hacen fallar la prueba; `moderate`/`minor` solo se registran.

## 3. Resultados automatizados

Suite simulada, corrida dos veces en Chromium, mobile-chromium y Firefox: 142 pruebas pasan y 8 se omiten (el diálogo del menú solo existe en viewport angosto) en cada corrida, sin intermitencias.

| Página | Tema | Viewport | Estados cubiertos | serious / critical | moderate / minor |
|---|---|---|---|---|---|
| `/` (ES) | claro y oscuro | escritorio y móvil | carga inicial; beats de la escena al 8 %, 45 % y 80 %; secciones experience, projects, stack, about, contact; visor de galería abierto; acordeón de caso expandido | 0 | 0 |
| `/en` (EN) | claro y oscuro | escritorio y móvil | los mismos | 0 | 0 |
| `/` y `/en` | claro y oscuro | móvil | menú (diálogo) abierto | 0 | 0 |
| `/` y `/en` (runtime real) | claro | escritorio | inicial, contacto, visor de galería con contenido sintético real | 0 | 0 |
| 404 estática (runtime real) | claro | escritorio | única | 0 | 0 |
| `/admin/login` (Filament, runtime real) | claro | escritorio | única | 0 critical (criterio: solo `critical`) | 0 |

Verificaciones estructurales (ambos idiomas): exactamente un `<h1>`; `html[lang]` coincide con el idioma; un `banner` (`<header>`), una `navigation` etiquetada, un `main`; todos los enlaces y botones tienen nombre accesible no vacío; toda `<img>` tiene atributo `alt`; el primer encabezado es `h1`. Nota de diseño: la página no tiene `<footer>`/`contentinfo` (el contacto es la última sección dentro de `main`); la prueba lo fija a propósito.

Falsabilidad demostrada: al inyectar `<button></button>` y `<img>` sin `alt`, axe falló con `button-name [critical]` e `image-alt [critical]` y la prueba se puso en rojo.

## 4. Hallazgos moderate/minor y su disposición

| Hallazgo | Disposición |
|---|---|
| Ninguna violación `moderate`/`minor` real (incluido `heading-order`) en las páginas públicas, 404 y login de Filament | Nada que corregir |
| `color-contrast` sobre el header fijo y el texto de la escena mientras la escena es visible: axe mide mal (tema oscuro: toma el fondo del `body` `#1A1411` y reporta 1,2:1 con tinta `#2D251B`; la captura muestra el fondo claro real) | Falso positivo aceptado, verificado por captura y por cálculo con tokens (sección 5). La prueba excluye solo `header` y `#top` del chequeo de contraste en los estados de escena y registra esas mediciones como `scene-unsampled` (minor). El contraste del resto de la página, y del header en cuanto sale de la escena, sí pasa por axe |

No se modificó ningún token ni marcado: no se encontró ningún defecto real de accesibilidad. No hay correcciones `fix(web)` en este cambio.

## 5. Contraste de los beats de la escena

Calculado con la fórmula WCAG sobre los tokens de `docs/design/phase-6/DESIGN_TOKENS.md` (AA exige 4,5:1 en texto normal y 3:1 en texto grande). El fondo claro es `#F5EFE6` (base del contenedor) y el promedio muestreado de la captura (`#FCEEDD` aprox.); el oscuro es el velo `#1A1411` y el fotograma nocturno `#1D140F`.

| Uso | Color sobre fondo | Ratio | AA |
|---|---|---|---|
| Texto beats 1-2 (`scene-ink`) | `#2D251B` sobre `#F5EFE6` / `#FCEEDD` | 13,20 / 13,23 | Pasa |
| Acento beats 1-2 (`scene-accent`) | `#9A4E2A` sobre `#F5EFE6` / `#FCEEDD` | 5,25 / 5,27 | Pasa |
| Cierre de la frase (`scene-muted`) | `#665244` sobre `#F5EFE6` / `#FCEEDD` | 6,43 / 6,45 | Pasa |
| Texto beat 3 (`scene-light`) | `#F3E9DD` sobre `#1A1411` / `#1D140F` | 15,20 / 15,11 | Pasa |
| Acento beat 3 (`scene-glow`) | `#E08E5E` sobre `#1A1411` / `#1D140F` | 7,12 / 7,07 | Pasa |
| Navegación sobre escena clara (`scene-ink`) | `#2D251B` sobre `#F5EFE6` | 13,20 | Pasa |
| Navegación sobre escena oscura (`scene-light`) | `#F3E9DD` sobre `#1A1411` | 15,20 | Pasa |

Muestreo de píxeles reales (zona del texto, con el texto oculto): promedio de fondo `#FEEFDE` al 8 %, `#F3E3D3` al 45 % y entre `#574335` (móvil) y `#45382F` (escritorio) al 80 %. El peor píxel puntual (halos de estrellas, trazos de sol/planta/nubes decorativos) baja a 3,5:1 en los beats 1-2 y a 2,5:1 (móvil) o 5,0:1 (escritorio) en el beat 3 al 80 %; son puntos aislados de decoración, no un fondo continuo, y no son un defecto automatizable. **Queda como punto de revisión visual manual** (sección 7): confirmar en móvil que el halo de las estrellas no se cruza con el texto del beat 3.

## 6. Elementos `incomplete` conocidos de axe

axe no puede evaluar el contraste de texto sobre video, canvas y SVG; los reporta como `incomplete` y no cuentan como violación. Aparecen siempre en la escena:

- Beats 1-2: `.text-scene-ink` (etiqueta con el nombre) y el titular `.text-[clamp(2.25rem,5vw,4.5rem)]`.
- Beat 2: `.text-[clamp(1.75rem,3.4vw,3.25rem)]`, `em` y `.text-scene-muted` (cierre de la frase).
- Beat 3 y contacto: `div:nth-child(1) > .text-scene-light`, `.text-[clamp(2rem,4vw,3.75rem)]` y `.text-scene-glow`.
- Header sobre la escena: marca (`.text-lg.font-display.font-light`) y enlaces `a[href$="#..."]`, y el botón del menú en móvil.

Todos se cubren con los ratios de la sección 5.

## 7. Limitaciones

- axe-core detecta aproximadamente el 30-40 % de los problemas de WCAG; no valida orden de lectura, calidad del texto alternativo, ni experiencia con tecnologías de apoyo.
- No se probó con lector de pantalla.
- La escena (video/canvas) impide la medición automática de contraste; se cubrió con cálculo sobre tokens y muestreo de píxeles.
- Filament es de terceros: solo se bloquea por `critical`; el resultado actual fue cero violaciones de cualquier impacto.
- Webkit/Safari no se incluyó en las corridas de axe.

## 8. Lista de verificación manual (para Luciano)

Completar en las columnas de resultado. No se rellenó ningún resultado.

| # | Verificación | Cómo | ES | EN | Resultado | Notas |
|---|---|---|---|---|---|---|
| 1 | Navegación solo con teclado | Recorrer toda la página con Tab/Shift+Tab, Enter, Espacio, Escape (menú, galería, acordeones, cambio de idioma y tema) sin mouse | | | | |
| 2 | Foco visible en cada control | Confirmar anillo de foco visible en enlaces, botones, galería, acordeón y menú | | | | |
| 3 | Zoom del navegador al 200 % | Sin pérdida de contenido ni de funciones | | | | |
| 4 | Reflow a 320 px CSS (zoom 400 % en 1280 px) | Sin scroll horizontal ni contenido cortado | | | | |
| 5 | Viewport móvil real | Objetivos táctiles cómodos, menú usable, texto legible, halo de estrellas del beat 3 sin cruzar el texto | | | | |
| 6 | Movimiento reducido (ajuste del sistema operativo) | La escena no se anima, el contenido sigue legible y completo | | | | |
| 7 | Nada crítico depende solo de hover | Toda información y acción es alcanzable con teclado y táctil | | | | |
| 8 | El orden de lectura coincide con el visual | Tabular y leer con el lector y comparar con el orden en pantalla | | | | |
| 9 | Lector de pantalla (NVDA o Narrator): landmarks | Lista de puntos de referencia: banner, navegación, principal | | | | |
| 10 | Lector de pantalla: lista de encabezados | Jerarquía coherente, un solo nivel 1 | | | | |
| 11 | Lector de pantalla: nombres de enlaces y botones | Cada enlace/botón se entiende fuera de contexto (CV, correo, LinkedIn, GitHub, tema, idioma) | | | | |
| 12 | Lector de pantalla: cambio de idioma | Se anuncia el cambio de idioma y el contenido se lee con la voz correcta | | | | |
