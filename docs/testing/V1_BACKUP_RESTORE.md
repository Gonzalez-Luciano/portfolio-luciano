# Backup y restore v1.0.0

## Método

Prueba desechable de punta a punta: `bash infra/validation/backup-restore-test.sh`. Usa solo los proyectos Compose `portfolio-v1-bkp-a` y `portfolio-v1-bkp-b` con `compose.production.yaml`, gateway en `127.0.0.1:28000` (nunca el 8000), un proyecto a la vez, secretos aleatorios en un archivo temporal fuera del repositorio que se borra al salir (trap). Los dos proyectos se destruyen con `down -v` al terminar, también ante fallos. No toca producción ni ningún otro proyecto.

Flujo: A desde volúmenes vacíos, migración (como `www-data`), contenido sintético publicado (`infra/validation/seed-synthetic.sh`: foto de perfil, imagen de proyecto, ícono de tecnología y ambos CV), registro de conteos por tabla, sha256 de cada archivo de ambos volúmenes, propietarios y hash del cuerpo de `GET /api/v1/es/projects`; `backup.sh`; `down -v` de A; B desde volúmenes vacíos **sin migrar** (el dump restaura el esquema); `restore.sh`; verificación antes de reiniciar la API (para que solo el restore garantice la propiedad de archivos), reinicio de la API y verificación HTTP; segundo caso; casos negativos; teardown.

Scripts probados: `infra/backup/backup.sh <proyecto> <salida>` y `infra/backup/restore.sh <proyecto> <entrada> [--force] [--skip-public-media]` (ver `docs/DEPLOYMENT.md`).

## Resultados (ejecución 2026-12-08, Windows 11 + Docker Desktop, MySQL 8.4.13)

Resultado global: **54 PASS / 0 FAIL**, duración total 177 s (tras la ronda de correcciones; antes 43/43 en 169 s).

| Etapa | Duración aprox. |
|---|---|
| A arriba + migrate | 30 s |
| Contenido sintético | 4 s |
| `backup.sh` | 3 s |
| B arriba vacío | 4 s |
| `restore.sh` (completo) | 5 s |
| Segundo caso (B recreado + restore parcial) | ~40 s |

Datos del origen: 26 tablas, 34 filas en total, 6 archivos en `api_private_media` (originales, CV ES/EN y copias), 4 archivos en `api_public_media`. Artefactos: `mysql.sql.gz` ~6 KB, `api_private_media.tar.gz` ~1,1 KB, `api_public_media.tar.gz` ~0,6 KB (contenido sintético mínimo).

| Verificación | Resultado |
|---|---|
| Conteo de filas igual en las 26 tablas (A vs B restaurada) | PASS |
| sha256 de todos los archivos, volumen privado y público | PASS |
| Propietario `uid:gid` por archivo idéntico al origen, y todo `33:33` (`www-data`), medido antes de reiniciar la API | PASS |
| Modos con lectura/escritura para usuario y grupo (esquema `ug+rwX`) | PASS |
| Hash del cuerpo de `/api/v1/es/projects` igual al de A | PASS |
| `/storage/projects/<uuid>.png` -> `200 image/png` | PASS |
| `/cv/luciano-gonzalez-es.pdf` y `-en.pdf` -> `200 application/pdf` | PASS |
| `/up` OK y `smoke-production.sh http://127.0.0.1:28000` todo PASS | PASS |
| `restore.sh --force` sobre datos existentes: conteos y hashes siguen iguales | PASS |

### Segundo caso: volumen público vacío (`--skip-public-media`)

Se recrea B vacío, se restauran base y media privada y el volumen `api_public_media` queda vacío (solo el `.gitignore` de la imagen). Observado y asserted:

- La API arranca sana y los conteos y los hashes de la media privada son iguales.
- `GET /storage/projects/<uuid>.png` -> `404`, hasta republicar el registro (coincide con "Frontera de backup/restore de assets" en `docs/DEPLOYMENT.md`).
- `GET /api/v1/es/projects` sigue respondiendo `200` con un cuerpo idéntico al original (la URL de la imagen sigue listada, apuntando a un 404).
- Los CV siguen respondiendo `200 application/pdf` porque se sirven desde la media privada.

### Casos negativos

| Caso | Resultado |
|---|---|
| Un byte alterado en un artefacto: `restore.sh` aborta con "MANIFEST verification failed" (exit 2) antes de tocar nada; la base sigue sin tablas y los volúmenes vacíos | PASS |
| `restore.sh` sobre destino con datos sin `--force`: rechaza (exit 3) | PASS |
| `backup.sh` con directorio de salida no vacío: rechaza | PASS |
| `backup.sh` y `restore.sh` con proyecto fuera de `portfolio-v1-*`: rechazan (exit 2) antes de usar Docker | PASS |
| Teardown: sin contenedores ni volúmenes remanentes de los dos proyectos | PASS |

### Ronda de correcciones: guardas que fallan cerradas

Se añadieron casos que primero fallaron (RED: 4 FAIL sobre el código anterior) y luego pasan:

| Caso | Resultado |
|---|---|
| Dump truncado pero con MANIFEST válido (re-hasheado) y `restore --force`: aborta antes de borrar; los conteos y el valor no ASCII siguen intactos | PASS |
| Sonda de "destino vacío" que falla (usuario de la aplicación bloqueado): el restore aborta sin importar (antes continuaba) | PASS |
| Directorio de salida vacío preexistente sobrevive a un backup fallido (queda vacío); el creado por el script se elimina | PASS |
| Valor utf8mb4 (acentos, símbolo, emoji) en el perfil sintético hace ida y vuelta por el backup/restore | PASS |

Ventana residual documentada: con `--force`, si la importación falla después de vaciar el destino, este queda vacío o parcial y el script lo indica (exit 5); no hay importación de prueba en una base scratch porque el usuario de la aplicación no puede crear bases.

## Decisiones

- Imagen del contenedor descartable: la imagen de la API del propio proyecto (ya local); se puede cambiar con `PORTFOLIO_BACKUP_HELPER_IMAGE`.
- Propiedad y modos: `production-entrypoint.sh` ejecuta `chown -R www-data:www-data` y `chmod -R ug+rwX` sobre `storage/` en cada arranque; el restore aplica lo mismo (uid/gid 33) a los dos volúmenes.
- Un volumen se considera vacío si solo contiene el `.gitignore` que trae la imagen. `--force` vacía el destino (tablas y volúmenes) antes de importar, para que el resultado sea exactamente el backup.

## Limitaciones

- Backup lógico (`mysqldump`), sin recuperación a un punto en el tiempo (PITR).
- `--single-transaction` da una base consistente sin bloquear, pero los archivos de media no se capturan en la misma instantánea que la base: para consistencia estricta hay que pausar las escrituras (detener la API) durante el backup.
- En restore real, detener la API antes; el script solo advierte si sigue corriendo.
- Cifrado, retención, agenda y copia externa quedan fuera del repositorio (operaciones).
- Medido con contenido sintético mínimo: las duraciones no extrapolan a volúmenes de producción.
