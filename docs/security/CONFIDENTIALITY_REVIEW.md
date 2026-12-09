# Revisión de confidencialidad (CV públicos y contenido publicable)

Fecha de revisión: 2026-12-08. Revisor: agente de la Task B13 (revisión asistida, no sustituye la decisión de Luciano).
Fuentes: `docs/content/CONFIDENTIALITY_MATRIX.md`, `docs/content/approved-assets/cv-es.pdf`, `cv-en.pdf` (texto extraído con `pdftotext`), `docs/content/CONTENT.{es,en}.md`, `api/app/Domain/Content/InitialPortfolioContent.php`.
No se editó ningún CV. Se citan solo los fragmentos mínimos para localizar cada observación.

La matriz declara los CV (`SRC-001`) fuera de su detalle derivado de afirmaciones, pero sus reglas PUB-002/PUB-007/PUB-022 a PUB-026 sí definen qué no debe publicarse. Los CV se descargan públicamente desde el portfolio, por lo que se contrastan con esas reglas.

## Decisión de Luciano (2026-12-09)

Luciano cambió la política de confidencialidad (ver la revisión del 2026-12-09 en `docs/content/CONFIDENTIALITY_MATRIX.md` y `docs/PROJECT.md`): se permite, a su discreción, nombrar a los empleadores, clientes y empresas con las que trabajó, nombrar los proveedores de pago e integraciones reales, incluir referencias y datos de contacto propios (incluido el teléfono móvil). Los CV de producción los carga él manualmente, por lo que tiene siempre la decisión final por documento.

Quedan **resueltos por política** los hallazgos de esta revisión sobre el nombre del empleador, los proveedores de pago (SIRO, CES, Mercado Pago), el teléfono móvil, la ciudad en el CV ES y la discrepancia entre la matriz (PUB-002) y la decisión D27 de la Fase 6: la etiqueta "Coned" pasa a ser coherente con la matriz. Siguen prohibidos, y no se encontraron en esta revisión: credenciales, endpoints privados, datos personales o financieros de terceros e identificadores internos, y métricas o clientes inventados.

Sigue abierta la observación sobre los metadatos de los PDF: no se inspeccionaron. Se sugiere que Luciano revise los campos de autor, título y productor de ambos CV antes de publicarlos.

## Tabla de revisión

| Ítem revisado | Regla de la matriz | Observación | Estado |
|---|---|---|---|
| CV ES y EN: nombre del empleador (encabezado de experiencia, ambos puestos) | PUB-002: sustituir por descripción neutra si Luciano lo aprueba; no publicar nombre de organización | Ambos CV nombran al empleador actual y al de la pasantía ("CONED"). El contenido aprobado (`CONTENT.*.md`) está anonimizado, pero la decisión D27 de la Fase 6 registra la etiqueta de organización y el contenido inicial la usa. Hay una discrepancia documental entre matriz y D27 | Resuelto por decisión de Luciano (2026-12-09) |
| CV ES y EN: proveedores de pago ("SIRO, CES y Mercado Pago") | PUB-007, PUB-015: reemplazar por `external payment API`; quitar nombres de proveedores | Los tres proveedores se nombran en la primera viñeta de experiencia. También aparecen en el texto de `problem_es/problem_en` del caso de trabajo `integrations-synchronization` del contenido inicial | Resuelto por decisión de Luciano (2026-12-09) |
| CV ES y EN: sistemas internos y alcance ("plataforma multiinstitución", "mesas de examen", "onboarding", "tickets, CRM") | PUB-006, PUB-009, PUB-011, PUB-012: generalizar; sin nombres de institución ni flujos privados | Descripciones genéricas, sin nombres de instituciones ni datos de alumnos. Se enumeran módulos (mesas de examen, comisiones, facturación, cuentas corrientes) con más detalle que `CONTENT.*.md` | Pendiente de Luciano (confirmar el nivel de detalle) |
| CV ES y EN: afirmaciones de rendimiento ("alto volumen de datos") | PUB-005, PUB-026: sin métricas ni cifras no verificadas | Sin cifras ni porcentajes; solo la expresión cualitativa "high-volume". No se detectaron métricas inventadas | Sin hallazgo (revisar si Luciano acepta la expresión) |
| CV ES y EN: teléfono y correo | PUB-029: solo el correo público canónico aprobado; no añadir metadatos de contacto inferidos | El correo coincide con la fuente pública SRC-009. El CV incluye además un número de teléfono móvil, que la matriz no lista como contacto público aprobado | Resuelto por decisión de Luciano (2026-12-09) |
| CV ES: ubicación ("Mar del Plata, Argentina") | Matriz: sin ubicación de empleador; la ubicación personal no está regulada | Ciudad personal en el CV ES; el CV EN solo indica "Argentina". Es dato personal, no del empleador | Resuelto por decisión de Luciano (2026-12-09) |
| CV ES y EN: educación (nombres de institución y curso) | No regulado por la matriz (formación propia) | Instituciones de la formación personal de Luciano, no del empleador | Sin hallazgo |
| CV ES y EN: proyecto propio ReservaHub, "Demo online/Código" | PUB-034: no presentar repositorios como proyectos aprobados | El CV lo presenta como proyecto personal con enlaces; el portfolio no tiene proyectos publicados. Los enlaces de los CV no se resolvieron (sin acceso externo) | Pendiente de Luciano (confirmar que es público y accesible) |
| CV: credenciales, endpoints, datos de alumnos o financieros, código | PUB-021 a PUB-025 (prohibidos) | No se encontraron credenciales, URLs privadas, identificadores, datos personales de terceros ni importes | Sin hallazgo |
| CV: metadatos del archivo PDF | PUB-030 (artefactos: nombres, rutas, metadatos) | `pdfinfo` no está disponible en el entorno de revisión; no se inspeccionaron autor, creador ni historial del PDF | Pendiente de Luciano (revisar autor, título y productor del PDF en un visor antes de publicar; sigue abierto) |
| `CONTENT.es.md` / `CONTENT.en.md` | PUB-001 a PUB-020, PUB-034 | Sin nombres de empleador, proveedores, instituciones ni cifras; "Tecnologías" solo lista PHP, Laravel, MySQL, APIs REST, Angular | Sin hallazgo |
| Contenido inicial (`InitialPortfolioContent.php`) y borradores de Fase 6 (`PhaseSixDraftContentSeeder.php`) | PUB-002, PUB-007, PUB-015, PUB-026 | Usan la etiqueta de organización de D27 y nombran a los tres proveedores en el texto del caso. Los borradores nacen como `draft`: no son públicos hasta que Luciano publique | Resuelto por decisión de Luciano (2026-12-09) |
| Código y tests del repositorio (búsqueda de nombres de empleador/proveedor) | PUB-021 a PUB-025 | Aparecen en el contenido inicial, el seeder de borradores y su test, y en documentos de planificación/arquitectura. No hay credenciales ni datos de terceros | Sin hallazgo adicional |

## Conclusión

- **No se detectó** información prohibida por la matriz (credenciales, endpoints privados, datos financieros o personales de terceros, métricas verificables).
- **Se señalaron para decisión de Luciano (resueltos por política el 2026-12-09, salvo el punto 5)**: (1) nombre del empleador en ambos CV; (2) nombres de los proveedores de pago en ambos CV y en el texto del caso de trabajo inicial; (3) teléfono móvil en el CV; (4) ciudad solo en el CV ES; (5) metadatos de los PDF sin inspeccionar; (6) discrepancia entre la matriz (anonimizar empleador/proveedores) y la decisión D27.
- Estas observaciones no se corrigen aquí: la matriz exige aprobación de Luciano para cada texto y artefacto.

## Aprobación final

Firma humana de la revisión de confidencialidad y del CV público: **Decisión final de Luciano al cargar los CV** (carga manual).
