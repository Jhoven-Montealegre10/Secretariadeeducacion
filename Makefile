# Atajos del entorno Docker de DESARROLLO (ver docker-compose.yml). No es el despliegue de producción.
#
#   make init              primera vez: secretos de desarrollo + base + migraciones + datos iniciales + app
#   make actualizar        traer los cambios de Git, reconstruir, migrar y reiniciar (úselo tras cada cambio)
#   make up / make down    levantar (reconstruye si cambió el código) / detener (los datos se conservan)
#   make migrate           aplicar migraciones con la cuenta migradora
#   make create-admin      crear el primer administrador (interactivo)
#   make test-unit         pruebas unitarias en contenedor
#   make test-integration  pruebas de integración contra el PostgreSQL del compose (no cambian sus contraseñas)
#   make check             lint, formato y tipos
#   make logs / make ps    registros y estado
#   make clean             detener y BORRAR los volúmenes (base y archivos de desarrollo)

COMPOSE ?= docker compose
SECRETS := storage/secretos
export HOST_UID ?= $(shell id -u)
export HOST_GID ?= $(shell id -g)

.PHONY: help init actualizar secrets build up down migrate seed create-admin logs ps test-unit test-integration check clean

help:
	@sed -n '1,12p' Makefile

init: secrets up seed
	@echo "Listo: http://localhost:$${PORT_FORWARD:-3000}  (cree el administrador con: make create-admin)"

# Actualización tras cambios nuevos: trae main (solo avance rápido: nunca mezcla ni pisa cambios locales),
# reconstruye las dos imágenes (código y dependencias), crea los secretos nuevos que falten, aplica las
# migraciones pendientes y reinicia el portal. Los datos de la base y los archivos subidos se conservan.
BRANCH ?= main
actualizar:
	git pull --ff-only origin $(BRANCH)
	$(MAKE) secrets
	$(MAKE) up
	$(COMPOSE) ps
	@echo "Actualizado: http://localhost:$${PORT_FORWARD:-3000}"

# Secretos de desarrollo FUERA del repositorio (storage/ está en .gitignore y en .dockerignore).
# Se generan con la propia imagen (no hace falta Node en el host). Dueño: el usuario node (UID 1000) del
# portal; grupo: el del usuario del host, que es con el que corre el contenedor de pruebas (su UID no
# siempre es 1000). Nadie más puede leerlos (carpeta 0750, archivos 0640). No sobrescribe secretos que ya
# existan, así que repetirlo es seguro (crea los que falten y corrige permisos).
secrets: build
	@mkdir -p $(SECRETS)
	@docker run --rm --user root -v "$(CURDIR)/$(SECRETS):/out" semibague-portal:local \
	  sh -c 'node dist/scripts/secretos.js generar --dir /out && chown -R 1000:$(HOST_GID) /out && chmod 750 /out && chmod 640 /out/*'

# Ambas imágenes: la del portal (runtime) y la de herramientas (pruebas, lint), para que las dos tengan
# las dependencias del package-lock.json actual.
build:
	$(COMPOSE) --profile tools build migrate test

# --build: si cambió el código o las dependencias se reconstruye la imagen (con caché, segundos si no cambió
# nada); sin él, Docker seguiría arrancando la imagen vieja después de un git pull. Las migraciones
# pendientes se aplican solas antes del portal (servicio migrate).
up:
	$(COMPOSE) up -d --build --wait app

down:
	$(COMPOSE) down

migrate:
	$(COMPOSE) run --rm migrate

seed:
	$(COMPOSE) run --rm --no-deps --entrypoint node app dist/scripts/seed.js

create-admin:
	$(COMPOSE) run --rm --no-deps --entrypoint node app dist/scripts/create-admin.js

logs:
	$(COMPOSE) logs -f --tail=100 app

ps:
	$(COMPOSE) ps

test-unit:
	$(COMPOSE) run --rm --build --no-deps test npm run test:unit

# Usa el superusuario del PostgreSQL del compose. Como ese servidor también aloja la base de desarrollo,
# se pasan las contraseñas ACTUALES de los roles: la suite las usa y nunca las cambia (docs/CALIDAD-Y-PRUEBAS.md).
test-integration:
	$(COMPOSE) run --rm --build -e TEST_PG_ADMIN_URL=postgres://postgres:$${POSTGRES_SUPERUSER_PASSWORD:-postgres}@db:5432/postgres test \
	  sh -c 'TEST_DB_APP_PASSWORD="$$(cat /run/secrets/DB_PASSWORD)" TEST_DB_MIGRATOR_PASSWORD="$$(cat /run/secrets/DB_MIGRATION_PASSWORD)" npm run test:integration'

check:
	$(COMPOSE) run --rm --build --no-deps test sh -c 'npm run lint && npm run format:check && npm run typecheck'

clean:
	$(COMPOSE) --profile tools down -v
