# Reglas del proyecto para Claude Code

## Docker siempre al día

El entorno Docker de desarrollo (`Dockerfile`, `docker-compose.yml`, `.dockerignore`, `Makefile`) debe seguir
funcionando con **cada** cambio. Antes de dar un cambio por terminado:

1. Revise si el cambio afecta a Docker y actualícelo en el mismo commit:
   - Una variable de entorno nueva o renombrada va a los servicios `app`, `migrate` o `test` de `docker-compose.yml`.
   - Un secreto nuevo va a `scripts/secretos.ts generar`, que usan `make secrets` y `make actualizar`.
   - Un archivo o carpeta nuevos que la aplicación lea en ejecución se copian en la etapa `runtime` del `Dockerfile`.
   - Una herramienta del sistema nueva se instala en la etapa `base` del `Dockerfile`.
   - Una versión nueva de Node va en `ARG NODE_VERSION` del `Dockerfile` y en `engines` de `package.json`.
   - Un comando nuevo para el equipo se agrega como objetivo de `Makefile`, con su línea en la ayuda del encabezado.
2. Si cambian los comandos o los pasos, actualice la sección Docker del `README.md` y la guía
   `docs/Guia-Docker-Desarrollador.pdf`.
3. Compruebe que el job `docker` de la CI quede en verde: construye el entorno con `make init`, verifica que el
   portal responda y ejecuta `make check`, `make test-unit` y `make test-integration`.

El equipo actualiza su entorno con `make actualizar`. `make up` reconstruye la imagen si cambió el código o las
dependencias y aplica las migraciones pendientes antes de arrancar el portal.

## Reglas de seguridad que no se negocian

- Sin contraseñas, claves ni tokens en el código, la documentación, `.env*`, el frontend ni Git. Los secretos se leen
  de archivos (`docs/SECRETOS.md`).
- No desactive controles de seguridad ni elimine o debilite pruebas para que algo pase. Una prueba no ejecutada no
  cuenta como aprobada.
- Los puertos de Docker se publican solo en `127.0.0.1`.
- La aplicación usa la cuenta de PostgreSQL sin DDL. Las migraciones usan la cuenta migradora.
