# v1.0.0: preparación de indexación (Fase E, E2)

Evidencia local de que el repositorio sirve lo que Search Console y Google necesitan. **Esto no es una afirmación de indexación**: no se contactó a Google, a Search Console ni al dominio público. Qué hace Google con estas páginas se observa después del deployment, con `docs/runbooks/SEARCH_CONSOLE.md`.

## Entorno

- Pila de producción desechable `portfolio-v1-index` (`compose.production.yaml`, imágenes construidas desde el HEAD de la rama), `127.0.0.1:28700`, analítica OFF, contenido sintético (`seed-synthetic.sh`). Desmontada al terminar con `down -v`.
- Comando: `bash infra/validation/smoke-production.sh http://127.0.0.1:28700`.

## Resultado

Humo de producción: **181/181**, 0 fallos (antes 166; 15 comprobaciones nuevas en el grupo `indexation readiness`).

| Requisito (spec 4.12) | Comprobación | Resultado local |
|---|---|---|
| `robots.txt` permite todo y apunta al sitemap | `robots allows all crawlers`, `robots sitemap` (existente) | PASS |
| Sitemap con `/` y `/en`, hreflang recíproco + `x-default` | `sitemap lists / and /en with reciprocal hreflang and x-default`; `sitemap urls` (existente) | PASS |
| Sitemap es XML | `sitemap is xml` | PASS (`text/xml; charset=utf-8`, ver nota) |
| hreflang en los documentos | `hreflang es/en/x-default in the document` en `/` y `/en` | PASS |
| Canonical auto-referenciado | `spanish canonical`, `english canonical` (existentes) | PASS |
| Sin `X-Robots-Tag` ni `noindex` en documentos del front | `frontend document has no X-Robots-Tag`, `robots meta allows indexing` en `/` y `/en` | PASS |
| `/es` 308 a `/` y `/en/` 308 a `/en` | `es redirect`, `en slash redirect` (existentes) | PASS |
| `/admin`, `/api/v1` y 404 con `noindex` | `admin noindex`, `api noindex`, `unknown page noindex` (existentes) | PASS |
| JSON-LD `Person` + `WebSite` válido | `JSON-LD parses as Person + WebSite` en `/` y `/en` | PASS |
| Googlebot sin trato distinto | `Googlebot user agent gets the same status and body` para `/`, `/en`, `/sitemap.xml`, `/robots.txt` (estado 200 y hash SHA-256 del cuerpo idénticos con y sin user agent) | PASS |

Nota sobre el tipo de contenido del sitemap: el servidor estático responde `text/xml; charset=utf-8`, no `application/xml`. Ambos tipos son válidos para Google y sitemaps.org, por lo que no se considera un defecto y la comprobación acepta los dos. No se cambió la configuración de Caddy.

## Lo que esto no demuestra

- Que Google haya descubierto, rastreado o indexado alguna URL.
- Cómo se comporta el borde (Cloudflare, Caddy global) frente a Googlebot real; la comparación con user agent se hizo contra el origen local y solo prueba que el código del repositorio no varía por user agent. El Googlebot real puede además ser filtrado por el borde por su IP, algo que solo se verifica en producción por operaciones (ver el runbook).
- Que `/en` vaya a mantener su canonical frente a la elección de Google.

Pendiente fuera del repositorio: verificación de dominio, envío del sitemap e inspección de URL (Luciano, tras el deployment).
