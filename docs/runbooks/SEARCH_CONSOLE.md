# Runbook: Google Search Console para lucianogonzalez.dev

Este runbook describe cómo verificar el dominio en Google Search Console y qué observar después. Lo ejecuta **Luciano** (o operaciones por el flujo DNS/Cloudflare existente) **después del deployment** de la release. Ningún agente del repositorio realiza estos pasos: el repositorio no toca DNS, Cloudflare, el VPS ni Search Console.

Qué garantiza el repositorio y qué no: `infra/validation/smoke-production.sh` comprueba que la aplicación sirve lo que Google necesita (grupo `indexation readiness`; evidencia local en `docs/testing/V1_INDEXATION.md`). Eso es **preparación**, no indexación. Que Google indexe las páginas depende de Google y puede tardar días o semanas; nada aquí lo promete.

## Contrato esperado por el repositorio

| Elemento | Valor esperado |
|---|---|
| `/` | Canonical `https://lucianogonzalez.dev/`, idioma español |
| `/en` | Canonical `https://lucianogonzalez.dev/en`, idioma inglés |
| hreflang | `es`, `en` y `x-default` (apunta a `/`), recíprocos en ambas páginas y en el sitemap |
| `/es` | `308` a `/` |
| `/en/` | `308` a `/en` |
| `/robots.txt` | `User-agent: *`, `Allow: /`, `Sitemap: https://lucianogonzalez.dev/sitemap.xml`, sin `Disallow` |
| `/sitemap.xml` | Solo `/` y `/en`, con alternates recíprocos y `x-default` |
| Documentos del front (`/`, `/en`) | Sin `X-Robots-Tag` ni `noindex` |
| `/admin`, `/api/v1`, 404, `/runtime-config.json` | `X-Robots-Tag: noindex, nofollow` |
| Datos estructurados | JSON-LD `Person` + `WebSite` en `/` y `/en` |
| Googlebot | Mismo estado y mismo cuerpo que cualquier cliente (el repositorio no bloquea ni varía por user agent) |

## Pasos

1. **Crear la propiedad de tipo "Dominio"** en Search Console para `lucianogonzalez.dev`. Cubre `https`, `http`, `www` y subdominios en una sola propiedad. Search Console entrega un registro TXT de verificación (`google-site-verification=...`). Se publica en el nombre/host raíz (vacío o `@`, según el panel DNS).
2. **Publicar el registro TXT** en la zona DNS del dominio, por el flujo DNS/Cloudflare existente (lo hace Luciano u operaciones). El repositorio no guarda ese valor ni modifica DNS.
3. **Verificar** la propiedad en Search Console. La propagación DNS puede tardar desde unas horas hasta 2-3 días; reintentar después.
4. **Conservar el registro TXT para siempre.** Borrarlo hace perder la verificación y el acceso a los datos. No es un paso de limpieza.
5. **Enviar el sitemap**: Sitemaps, añadir `https://lucianogonzalez.dev/sitemap.xml`. Esperado: estado "Correcto" y 2 URL descubiertas (`/` y `/en`). "No se pudo obtener" justo tras enviarlo suele ser transitorio; reintentar a las pocas horas y revisar la sección de ajustes de borde más abajo.
6. **Inspeccionar `https://lucianogonzalez.dev/`**: Inspección de URL. Si aún no está indexada, ejecutar **Probar URL en vivo** y comprobar que es accesible, que el canonical declarado es `/` y que el rastreo y la indexación están permitidos.
7. **Inspeccionar `https://lucianogonzalez.dev/en`** con el mismo procedimiento (canonical esperado: `/en`).
8. **Inspeccionar `https://lucianogonzalez.dev/es`**: lo esperado es que **no** sea una página indexable. Como `/es` no está en el sitemap, solo aparecerá en los informes **si Google la descubre** (enlaces externos, historial), y entonces se informa como **"Página con redirección"** (redirige a `/`). Eso es correcto y no es un error: `/es` existe solo como alias que redirige con `308`. Que no aparezca tampoco es un problema. La prueba en vivo sigue la redirección y muestra la página final (`/`), mientras que la vista indexada muestra el estado de redirección.
9. **Solicitar indexación** de `/` y `/en` desde la inspección, tras el test en vivo correcto. No solicitarla para `/es`. Es una solicitud, no una garantía.
10. **Monitorear** con la lista siguiente durante las semanas posteriores.

## Qué monitorear

- **Indexación de páginas**: `/` y `/en` pasan a "Indexada". Hasta entonces "Descubierta, actualmente sin indexar" o "Rastreada, actualmente sin indexar" son estados habituales de un dominio nuevo y no implican un defecto.
- **Exclusiones**: la lista esperada solo contiene, si Google llega a descubrirlas, `/es` ("Página con redirección"), `/en/` (redirección) y las rutas con `noindex` (`/admin`, `/api/...`, 404). Cualquier otra exclusión se investiga.
- **Datos estructurados / mejoras**: `Person` y `WebSite` sin errores ni advertencias críticas. La prueba de resultados enriquecidos puede usarse sobre `/` y `/en`. Los datos estructurados no garantizan ningún resultado enriquecido.
- **Errores de rastreo**: Configuración, estadísticas de rastreo, y los informes de indexación (errores de servidor 5xx, 4xx, bloqueado por robots.txt). Esperado: ninguno.
- **Rendimiento**: impresiones, clics, CTR, consultas, países y dispositivos. Con un sitio nuevo tardan en aparecer y con pocos datos; no se interpretan como éxito o fracaso en los primeros días.

## Si `/en` aparece como "Duplicada: Google eligió una canónica diferente"

El sitio declara `/en` como canonical de la versión en inglés y `/` como la de español, con hreflang recíproco. Si Search Console informa que Google eligió otra canónica para `/en`:

1. Abrir la Inspección de URL de `/en` y comparar "Canónica declarada por el usuario" con "Canónica seleccionada por Google".
2. Comprobar con la prueba en vivo que Google ve el HTML en inglés (`<html lang="en">`, canonical `/en`, título y descripción en inglés) y no una variante en español o una página de desafío. El contenido visible del front se hidrata en el cliente desde la API; el HTML estático ya trae título, descripción, canonical, hreflang y JSON-LD por idioma.
3. Verificar que hreflang es recíproco (ambas páginas se referencian y `x-default` apunta a `/`) con la prueba en vivo y con el sitemap.
4. Esperar: Google puede tardar en procesar hreflang, y dos páginas casi idénticas en estructura pueden agruparse temporalmente. Es una señal, no una orden.
5. Si persiste, **no** cambiar el canonical a ciegas. Documentar el hallazgo y decidir en el repositorio (por ejemplo, diferenciar más el contenido estático por idioma). Un cambio así es una tarea de desarrollo con su ciclo de revisión, no un ajuste operativo.

## Ajustes de borde que operaciones debería revisar (sin que el repositorio los cambie)

Cloudflare y el Caddy global pertenecen a operaciones; el repositorio solo declara qué espera. Antes o durante el paso 5 conviene confirmar que ninguno de estos ajustes bloquea o altera a Googlebot:

- Bot Fight Mode / Super Bot Fight Mode, "Bloquear bots de IA" y reglas de WAF o de limitación que desafíen o bloqueen a bots verificados. Googlebot debería pasar como bot verificado.
- Modo "Estoy bajo ataque" o desafíos gestionados aplicados a todo el sitio.
- Cloudflare Access: si se aplica a `/admin` como defensa adicional, que no cubra `/`, `/en`, `/robots.txt` ni `/sitemap.xml`.
- Funciones que reescriben el HTML (ofuscación de correo, Rocket Loader, minificación automática) o que inyecten contenido en `/robots.txt` (por ejemplo, directivas gestionadas por Cloudflare): deben dejar intactos el HTML estático, el canonical, hreflang y el JSON-LD, y no añadir `Disallow` a `robots.txt` sin que se decida a propósito.
- Cabeceras `X-Robots-Tag` añadidas en el borde: no deben aparecer en `/`, `/en` ni `/sitemap.xml`.
- Caché de `/sitemap.xml` y `/robots.txt`: que no sirva versiones antiguas tras un cambio.

Una comprobación sencilla desde el exterior es pedir `/`, `/en`, `/sitemap.xml` y `/robots.txt` con el user agent de Googlebot y sin él y comparar estado y cuerpo; el smoke hace esa comparación contra el origen. El resultado contra el dominio público lo ejecuta Luciano u operaciones, no el repositorio.

## Fuera de alcance de este runbook

- La analítica vive en `analytics.lucianogonzalez.dev`, un proveedor aparte (ver `docs/runbooks/UMAMI.md`). No es contenido del portfolio y no debe indexarse como tal; si se quisiera una propiedad propia, es una decisión de operaciones. La propiedad de Dominio ya lo cubriría como subdominio.
- No hay formulario de contacto ni otras rutas públicas que indexar: el sitio es de una sola página por idioma.
