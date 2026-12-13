# v1.0.0 — Informe de accesibilidad

Fecha de la corrida: 2026-12-09. Rama `feat/v1.0.0-release-readiness`.

**Qué está demostrado y qué no.** axe-core encontró 0 violaciones `serious`/`critical` en el DOM que puede evaluar. El texto de la escena sobre video/canvas/SVG **no es evaluable por axe** (lo reporta como `incomplete`) y solo se cubre con el cálculo de ratios de los tokens y con un muestreo de píxeles, que dejó un hallazgo (F-1, sección 4.1), **cerrado por verificación visual de Luciano el 2026-12-10**: un peor caso de 2,5:1 en el texto del beat 3 en móvil. El contraste a nivel de píxel de la escena **no está verificado por CI**; CI solo verifica los pares de tokens (`web/src/lib/contrast.test.ts`). Los resultados manuales (sección 8) **no están completados**: los llena Luciano.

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

Suite simulada, corrida dos veces en Chromium, mobile-chromium y Firefox durante C6: 142 pruebas pasan y 8 se omiten (el diálogo del menú solo existe en viewport angosto) en cada corrida, sin intermitencias.

| Página | Tema | Viewport | Estados cubiertos | serious / critical | moderate / minor |
|---|---|---|---|---|---|
| `/` (ES) | claro y oscuro | escritorio y móvil | carga inicial; beats de la escena al 8 %, 45 % y 80 %; secciones experience, projects, stack, about, contact; visor de galería abierto; acordeón de caso expandido | 0 | 0 reales; mediciones `scene-unsampled` minor en carga inicial y beats (ver sección 4) |
| `/en` (EN) | claro y oscuro | escritorio y móvil | los mismos | 0 | igual que `/` |
| `/` y `/en` | claro y oscuro | móvil | menú (diálogo) abierto | 0 | 0 |
| `/` y `/en` (runtime real) | claro | escritorio | inicial, contacto, visor de galería con contenido sintético real | 0 | 0 |
| 404 estática (runtime real) | claro | escritorio | única | 0 | 0 |
| `/admin/login` (Filament, runtime real) | claro | escritorio | única | 0 critical (criterio: solo `critical`) | 0 |

Verificaciones estructurales (ambos idiomas): exactamente un `<h1>`; `html[lang]` coincide con el idioma; un `banner` (`<header>`), una `navigation` etiquetada, un `main`; todos los enlaces y botones tienen nombre accesible no vacío; toda `<img>` tiene atributo `alt`; el primer encabezado es `h1`. Nota de diseño: la página no tiene `<footer>`/`contentinfo` (el contacto es la última sección dentro de `main`); la prueba lo fija a propósito.

Falsabilidad demostrada: al inyectar `<button></button>` y `<img>` sin `alt`, axe falló con `button-name [critical]` e `image-alt [critical]` y la prueba se puso en rojo.

## 4. Hallazgos moderate/minor y su disposición

| Hallazgo | Disposición |
|---|---|
| Ninguna violación `moderate`/`minor` real (incluido `heading-order`, ahora asertado: sin niveles saltados) en las páginas públicas, 404 y login de Filament | Nada que corregir |
| `color-contrast` sobre el header fijo y el texto de la escena mientras la escena es visible: axe mide mal (tema oscuro: toma el fondo del `body` `#1A1411` y reporta 1,2:1 con tinta `#2D251B`; la captura muestra el fondo claro real) | Se registraron 20 mediciones `scene-unsampled` (minor) por corrida de tres proyectos (12 en Chromium+Firefox de escritorio, 8 en móvil), todas del mismo origen: header y texto sobre la escena en carga inicial y beats. Falso positivo aceptado para el header, verificado por captura y por cálculo con tokens (sección 5); **no** se acepta para el texto del beat 3 (ver F-1). La prueba excluye solo `header` y `#top` del chequeo de contraste en los estados de escena y registra esas mediciones como `scene-unsampled` (minor). El contraste del resto de la página, y del header en cuanto sale de la escena, sí pasa por axe |

No se modificó ningún token ni marcado: no se encontró ningún defecto real de accesibilidad. No hay correcciones `fix(web)` en este cambio.

### 4.1 Hallazgos (estado: F-1 cerrado por Luciano el 2026-12-10)

**F-1 (CERRADO, aceptado por Luciano) — contraste de peor caso 2,5:1 en el texto del beat 3 sobre halos de estrellas (móvil, ~80 % de scroll).** Verificado visualmente por Luciano el 2026-12-10: "Se ve bien, no hace falta un cambio." Sin cambio de código. La medición de 2,5:1 se conserva como historia; CI sigue sin verificar el contraste a nivel de píxel de la escena.

- Evidencia: muestreo de píxeles reales en la zona del texto (texto oculto) en viewport móvil 412x915, beat 3 al 80 %: el píxel más claro del fondo da 2,5:1 contra `scene-light` (`#F3E9DD`); el promedio del fondo (`#574335`) da aproximadamente 7,7:1. En escritorio el peor caso es 5,0:1.
- Severidad (evaluación honesta): posible fallo de WCAG 1.4.3 (AA) en píxeles aislados, severidad media provisoria. El impacto real depende de cuántos píxeles de los glifos y qué área de texto quedan sobre un halo; el muestreo no lo midió. Si solo roza algunas letras en un instante del scroll, el impacto es bajo; si un halo cubre palabras completas, es un fallo de legibilidad.
- Cómo decidir: mirar el beat 3 en un teléfono (o viewport móvil) en esa posición de scroll, en ambos temas, y juzgar si el texto es cómodamente legible (fila 5b de la lista manual).
- Opciones para decidir, sin implementar ninguna: (a) sombra de texto o velo suave detrás del texto del beat 3; (b) reducir la opacidad de las estrellas bajo la columna de texto; (c) aceptarlo como excepción documentada.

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

Muestreo de píxeles reales (zona del texto, con el texto oculto): promedio de fondo `#FEEFDE` al 8 %, `#F3E3D3` al 45 % y entre `#574335` (móvil) y `#45382F` (escritorio) al 80 %. El peor píxel puntual (halos de estrellas, trazos de sol/planta/nubes decorativos) baja a 3,5:1 en los beats 1-2 y a 2,5:1 (móvil) o 5,0:1 (escritorio) en el beat 3 al 80 %; son píxeles de decoración detrás del texto. WCAG 1.4.3 mide los píxeles detrás del texto, así que puede ser un fallo AA real, no un tema decorativo. Esto no se descarta: es el hallazgo abierto F-1 (sección 4.1).

## 6. Elementos `incomplete` conocidos de axe

axe no puede evaluar el contraste de texto sobre video, canvas y SVG; los reporta como `incomplete` y no cuentan como violación. Aparecen siempre en la escena:

- Beats 1-2: `.text-scene-ink` (etiqueta con el nombre) y el titular `.text-[clamp(2.25rem,5vw,4.5rem)]`.
- Beat 2: `.text-[clamp(1.75rem,3.4vw,3.25rem)]`, `em` y `.text-scene-muted` (cierre de la frase).
- Beat 3 y contacto: `div:nth-child(1) > .text-scene-light`, `.text-[clamp(2rem,4vw,3.75rem)]` y `.text-scene-glow`.
- Header sobre la escena: marca (`.text-lg.font-display.font-light`) y enlaces `a[href$="#..."]`, y el botón del menú en móvil.

Todos se cubren con los ratios de la sección 5.

## 7. Limitaciones

- El contraste a nivel de píxel de la escena no está verificado por CI. CI solo verifica los pares de tokens (`web/src/lib/contrast.test.ts`, mutación probada) y axe sobre el DOM evaluable.
- axe-core detecta aproximadamente el 30-40 % de los problemas de WCAG; no valida orden de lectura, calidad del texto alternativo, ni experiencia con tecnologías de apoyo.
- No se probó con lector de pantalla.
- La escena (video/canvas) impide la medición automática de contraste; se cubrió con cálculo sobre tokens y muestreo de píxeles.
- Filament es de terceros: solo se bloquea por `critical`; el resultado actual fue cero violaciones de cualquier impacto.
- WebKit/Safari: la corrida de C6 no incluyó WebKit. La regresión final de C11 corrió `a11y.spec.ts` (junto con `states` y `motion`) también en `webkit` (112 OK, 15 omitidas, 0 fallos en la corrida conjunta) y `mobile-webkit` (118 OK, 9 omitidas, 0 fallos), y el runtime `a11y-runtime` en webkit (ver `docs/testing/V1_PHASE_C.md`). Eso es el WebKit de Playwright en Windows, no Safari ni un iPhone reales.

## 8. Lista de verificación manual (para Luciano)

Completar en las columnas de resultado. No se rellenó ningún resultado.

| # | Verificación | Cómo | ES | EN | Resultado | Notas |
|---|---|---|---|---|---|---|
| 1 | Navegación solo con teclado | Recorrer toda la página con Tab/Shift+Tab, Enter, Espacio, Escape (menú, galería, acordeones, cambio de idioma y tema) sin mouse | | | | |
| 2 | Foco visible en cada control | Confirmar anillo de foco visible en enlaces, botones, galería, acordeón y menú | | | | |
| 3 | Zoom del navegador al 200 % | Sin pérdida de contenido ni de funciones | | | | |
| 4 | Reflow a 320 px CSS (zoom 400 % en 1280 px) | Sin scroll horizontal ni contenido cortado | | | | |
| 5b | **F-1**: beat 3 en teléfono o viewport móvil a ~80 % de scroll, en tema claro y oscuro | ¿El texto es cómodamente legible con los halos de estrellas detrás? Anotar si algún halo cubre palabras completas | | | | | Cerrado: Verificado visualmente por Luciano el 2026-12-10: "Se ve bien, no hace falta un cambio." |
| 5 | Viewport móvil real | Objetivos táctiles cómodos, menú usable, texto legible, halo de estrellas del beat 3 sin cruzar el texto | | | | |
| 6 | Movimiento reducido (ajuste del sistema operativo) | La escena no se anima, el contenido sigue legible y completo | | | | |
| 7 | Nada crítico depende solo de hover | Toda información y acción es alcanzable con teclado y táctil | | | | |
| 8 | El orden de lectura coincide con el visual | Tabular y leer con el lector y comparar con el orden en pantalla | | | | |
| 9 | Lector de pantalla (NVDA o Narrator): landmarks | Lista de puntos de referencia: banner, navegación, principal | | | | |
| 10 | Lector de pantalla: lista de encabezados | Jerarquía coherente, un solo nivel 1 | | | | |
| 11 | Lector de pantalla: nombres de enlaces y botones | Cada enlace/botón se entiende fuera de contexto (CV, correo, LinkedIn, GitHub, tema, idioma) | | | | |
| 12 | Lector de pantalla: cambio de idioma | Se anuncia el cambio de idioma y el contenido se lee con la voz correcta | | | | |
| 13 | **WCAG 2.4.11 foco no oculto** | Con Tab y Shift+Tab, comprobar que la navegación fija no tapa el elemento enfocado (también al subir) | | | | |
| 14 | **WCAG 1.4.12 espaciado de texto** | Aplicar con una hoja de estilos de usuario o bookmarklet: interlineado 1,5, párrafos 2em, letras 0,12em, palabras 0,16em; nada debe recortarse ni superponerse | | | | |
| 15 | **WCAG 2.5.8 tamaño de objetivo** | Los controles interactivos miden al menos 24x24 px CSS (la app usa `min-h-11` en muchos) en móvil y escritorio | | | | |
