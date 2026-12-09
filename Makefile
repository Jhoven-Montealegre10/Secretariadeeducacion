# Atajos del entorno Docker de DESARROLLO (ver docker-compose.yml). No es el despliegue de producción.
#
#   make init              primera vez: secretos de desarrollo + base + migraciones + datos iniciales + app
#   make up / make down    levantar / detener (los datos se conservan en volúmenes)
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

.PHONY: help init secrets build up down migrate seed create-admin logs ps test-unit test-integration check clean

help:
	@sed -n '1,11p' Makefile

init: secrets up seed
	@echo "Listo: http://localhost:$${PORT_FORWARD:-3000}  (cree el administrador con: make create-admin)"

# Secretos de desarrollo FUERA del repositorio (storage/ está en .gitignore y en .dockerignore).
# Se generan con la propia imagen (no hace falta Node en el host) y quedan legibles solo por el
# usuario node (UID 1000) de los contenedores. No sobrescribe secretos que ya existan.
secrets: build
	@mkdir -p $(SECRETS)
	@docker run --rm --user root -v "$(CURDIR)/$(SECRETS):/out" semibague-portal:local \
	  sh -c 'node dist/scripts/secretos.js generar --dir /out && chown -R 1000:1000 /out && chmod 700 /out'

build:
	$(COMPOSE) build migrate

up:
	$(COMPOSE) up -d --wait app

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
	$(COMPOSE) run --rm --no-deps test npm run test:unit

# Usa el superusuario del PostgreSQL del compose. Como ese servidor también aloja la base de desarrollo,
# se pasan las contraseñas ACTUALES de los roles: la suite las usa y nunca las cambia (docs/CALIDAD-Y-PRUEBAS.md).
test-integration:
	$(COMPOSE) run --rm -e TEST_PG_ADMIN_URL=postgres://postgres:$${POSTGRES_SUPERUSER_PASSWORD:-postgres}@db:5432/postgres test \
	  sh -c 'TEST_DB_APP_PASSWORD="$$(cat /run/secrets/DB_PASSWORD)" TEST_DB_MIGRATOR_PASSWORD="$$(cat /run/secrets/DB_MIGRATION_PASSWORD)" npm run test:integration'

check:
	$(COMPOSE) run --rm --no-deps test sh -c 'npm run lint && npm run format:check && npm run typecheck'

clean:
	$(COMPOSE) --profile tools down -v
