# Seguridad de archivos subidos (auditoría v1.0.0)

Alcance: Phase 9 "Validación de archivos / Límites de tamaño / Sanitización / Revisión del CV público".
Estado auditado: rama `feat/v1.0.0-release-readiness`. Referencias `archivo:línea` sobre el código de `api/`.
Tests que fijan estos contratos: `api/tests/Feature/Assets/UploadSecurityTest.php` (más `AssetLifecycleTest`, `CvDownloadTest`, `PrivateDiskAccessTest`).

## 1. Modelo general

Toda subida pasa por dos capas:

1. **Formulario Filament** (cliente + reglas de Livewire en el servidor): `acceptedFileTypes` y `maxSize`. Filament añade reglas de validación reales de servidor: `mimetypes:` (`vendor/filament/forms/src/Components/BaseFileUpload.php:305-308`) y `max:` (`:460-463`). Todos los campos usan `storeFiles(false)`: Filament no guarda nada, solo entrega el `TemporaryUploadedFile` al código de la página.
2. **Capa de dominio** `AssetLifecycleService::stage()` (`api/app/Domain/Assets/AssetLifecycleService.php:36-60`), que es la autoridad final y la única que escribe en disco. No confía en Filament.

Comprobaciones de `stage()` (`:39-45`):

- MIME = `$upload->getMimeType()`, que en Symfony se obtiene por **inspección del contenido** (finfo/magic bytes), no por el MIME declarado por el cliente. Se rechaza si no está en la lista de la clase.
- Tamaño `1 <= size <= maximum` (`:43`).
- CV: además la extensión del nombre original debe ser `pdf` (`:43`).
- La extensión almacenada se **deriva del MIME detectado** (`:47-52`), nunca del nombre del cliente.
- Ruta generada: `{namespace}/{Str::uuid()}.{ext}` (`:53`) y se escribe con `putFileAs($namespace, $upload, basename($path))` (`:55`): el nombre del cliente nunca interviene.
- Tabla por clase: `AssetLifecycleService.php:654-661`.

El disco `local` (privado, `storage/app/private`) tiene `serve => false` (`api/config/filesystems.php:33-45`): no existe ninguna ruta `storage/{path}` hacia el original privado. Solo el código de aplicación lo lee (`CvDownloadController` y la copia a `public` en el servicio).

## 2. Tabla de auditoría por clase de activo

| Aspecto | Foto de perfil | Imagen de proyecto | Icono de tecnología | CV (PDF) |
|---|---|---|---|---|
| Formulario Filament | `EditProfile.php:125-131` | `ProjectForm.php:103-108` | `TechnologyForm.php:48-52` | `CvDocumentForm.php:51-55` |
| MIME permitido | jpeg, png, webp | jpeg, png, webp (`PublicationValidator::PROJECT_IMAGE_MIMES`, `PublicationValidator.php:54`) | png, webp | `application/pdf` |
| MIME: ¿sniffing servidor? | Si: `getMimeType()` por contenido (`:39`); Filament `mimetypes:` tambien | Si (igual) | Si (igual). SVG, GIF y JPEG rechazados | Si, y ademas extension `.pdf` obligatoria (`:43`) |
| Manejo de extensión | Se ignora la del cliente; se deriva del MIME (`:47-52`) | Idem | Idem | Debe ser `pdf` para entrar; la guardada es `.pdf` generada |
| Máximo cliente (Filament) | 5 MiB (`maxSize(5*1024)`) | 8 MiB | 1 MiB | 5 MiB |
| Máximo dominio | 5 MiB (`:658`) | 8 MiB (`:659`) | 1 MiB (`:660`) | 5 MiB (`:661`) |
| Nombre almacenado | `profiles/<uuid>.<ext>` | `projects/<uuid>.<ext>` | `technologies/<uuid>.<ext>` | `cv/<uuid>.pdf` |
| ¿Contiene nombre del cliente? | No | No | No | No |
| Namespace | Privado `profiles/`; copia pública `profiles/<otro uuid>` solo si visible | Privado `projects/`; copia pública solo si visible | Privado `technologies/`; copia pública solo si visible | Solo privado `cv/` (`public => false`, `:661`); nunca hay copia pública |
| Regla de publicación | Copia pública solo si `Published && is_visible` (`replace()` `:68-70`, `show()` `:140-153`); `returnToDraft/hide/remove/delete` retiran la copia (`reduce()` `:323-453`) | Idem; galería en `showProject()` `:175-232` y `ProjectGalleryService` | Idem | N/A |
| Privacidad / servicio | Original privado nunca servido; el API solo expone `/storage/<public_path>` si existe en disco `public` (`ProfileResource.php:77-81`) | `ProjectResource.php:47-48` | `TechnologyResource.php:20` | `CvDownloadController.php:19-26`: solo `publiclyAvailable()` (`Published` y `is_visible`, `CvDocument.php:22-25`) |
| Resistencia a path traversal | Nombre generado; `putFileAs` recibe `basename()` de una ruta generada | Idem | Idem | Idem; nombre de descarga fijo `luciano-gonzalez-{es,en}.pdf`; rutas `/cv/*` sin segmentos dinamicos |
| Mensajes de error | `AssetValidationException` genérico en `:44`; fallos operativos -> `AssetOperationException` genérica (`operationFailure()` `:631-642`); en el panel `SafeFailureMessage::for()` (`api/app/Filament/Support/SafeFailureMessage.php`, Task B9) | Idem | Idem | Idem |

### 2.1 Subidas temporales de Livewire

- Filament con `storeFiles(false)` deja el archivo en `livewire-tmp` del disco por defecto (`config('filesystems.default')` = `local`, privado: `FileUploadConfiguration::disk()`), no en un disco público.
- El endpoint `livewire.upload-file` exige URL firmada (`FileUploadController::handle`, `abort_unless(hasValidRelativeSignature(), 401)`) y `throttle:60,1` + grupo `web`. Test: `UploadSecurityTest::test_the_livewire_temporary_upload_endpoint_refuses_unsigned_requests`.
- **Limpieza**: Livewire elimina temporales de más de 24 h (`cleanup => true`) al arrancar un componente con `WithFileUploads` (`WithFileUploads.php:30-31`). No hay tarea programada propia: un temporal huérfano puede vivir hasta 24 h y hasta la siguiente visita a un formulario con subida (riesgo residual bajo; el disco es privado).
- **Reglas por defecto (hallazgo H1, corregido)**: Livewire valida los temporales solo con `['required','file','max:12288']` (cualquier tipo, 12 MiB). Ahora `api/config/livewire.php` las limita a `max:8192` (el mayor límite permitido) y `mimetypes:image/jpeg,image/png,image/webp,application/pdf` (sniffing de contenido). Los límites por clase y la validación definitiva siguen en dominio/Filament.

## 3. Privacidad del CV público

- Rutas fijas `/cv/luciano-gonzalez-es.pdf` y `/cv/luciano-gonzalez-en.pdf` (`routes/web.php:10-16`), `throttle:cv-download` (30/min por IP, `AppServiceProvider.php:59`).
- `CvDownloadController::stream()` (`:19-26`) busca solo CVs `publiclyAvailable()` del idioma; si no existe, o el archivo privado no está en disco, `abort(404)`.
- **Borrador, publicado-oculto, ausente y archivo faltante responden todos 404 con el mismo cuerpo**; el código nunca emite 403, así que no hay diferencia observable que revele existencia. Test: `UploadSecurityTest::test_unpublished_cvs_are_not_served_and_look_identical_to_a_missing_cv`.
- Cabeceras de la descarga: `Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, `Content-Disposition: attachment; filename=luciano-gonzalez-<loc>.pdf` (`Storage::download`, `:22-26`).
- Los CV no se copian al disco `public` jamás (`public => false`).

## 4. Hallazgos

| ID | Severidad | Hallazgo | Estado |
|---|---|---|---|
| H1 | Baja-media (defensa en profundidad) | El endpoint de subida temporal de Livewire aceptaba cualquier archivo (PHP, SVG, ZIP...) de hasta 12 MiB en `livewire-tmp` (disco privado, requiere URL firmada de un componente con subidas, es decir sesión del panel). No era alcanzable sin autenticación y el dominio habria rechazado el archivo al guardar, pero ampliaba la superficie y el almacenamiento temporal. Probado en rojo con 5 casos (`php`, `html .png`, `svg`, `zip`, `> 8 MiB`). | Corregido en `api/config/livewire.php`; los 5 casos y los flujos Filament/Livewire existentes en verde |

No se encontraron defectos en la capa de dominio: el sniffing real de contenido, los límites exactos (maximo OK, maximo+1 rechazado, 0 bytes rechazado), los nombres generados (UUID) y la ausencia de copia pública para borradores/ocultos/CV se comportan segun lo previsto y quedan fijados con tests.

## 5. Riesgos residuales

1. **Poliglotas validos.** El sniffing mira los magic bytes; no se re-codifica la imagen. Un PNG/JPEG/WebP real con una cola de script se acepta (fijado por `test_png_polyglot_with_a_php_trailer_is_stored_only_as_an_inert_generated_png`). Mitigaciones vigentes: extension y nombre siempre generados (`.png/.jpg/.webp/.pdf`, nunca `.php`), tipo MIME fijado por la extension en la entrega, sin handler PHP en las rutas de medios y subida solo desde el panel autenticado. Mejora opcional futura: re-codificar imágenes con GD/Imagick (decisión de diseño, fuera de esta tarea) y comprobar el pie `%%EOF` / estructura en PDFs.
2. **PDF no analizado.** Un PDF valido por magic bytes puede contener JavaScript o enlaces. Se sirve solo como descarga (`attachment` + `nosniff`) y lo sube el propietario; no hay escaneo antivirus.
3. **Cabeceras de la ruta `/storage/*` (copias publicas).** Las sirve el servidor estatico; su `Content-Type`/`nosniff` y la CSP dependen de la configuración del gateway y quedan fuera del alcance de esta tarea (cubierto por el trabajo de cabeceras).
4. **Temporales huérfanos** en `livewire-tmp` hasta 24 h (sección 2.1).
5. **Tamaño efectivo del limite 8192 KiB en Livewire** coincide con el mayor limite de dominio; las clases con limite menor (icono 1 MiB, perfil/CV 5 MiB) pueden subir un temporal más grande, que la validación de Filament y el dominio rechazan despues.
6. La comprobación del MIME en tests se hace con archivos reales (no `UploadedFile::fake()`, que devuelve el MIME declarado y ocultaria el sniffing).
