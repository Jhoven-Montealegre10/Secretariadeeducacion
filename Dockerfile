# syntax=docker/dockerfile:1
#
# Imagen del Portal de la Secretaría de Educación de Ibagué.
#
# El proyecto se ejecuta normalmente en el host con `npm`; esta imagen es un entorno local
# reproducible (ver docker-compose.yml). Respeta el modelo del proyecto:
#   - TypeScript estricto compilado a dist/ (sin ejecutar tsc en producción).
#   - Dos cuentas de PostgreSQL: la app nunca aplica DDL; las migraciones usan el migrador.
#   - Los secretos NO se hornean en la imagen: llegan como archivos en /run/secrets.

ARG NODE_VERSION=24

# ---------------------------------------------------------------- base (dependencias)
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV NODE_ENV=development \
    npm_config_update_notifier=false \
    npm_config_fund=false \
    npm_config_audit=false
WORKDIR /app

# psql lo necesitan las pruebas de integración (test/support/harness.ts) y el equipo de operación.
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# --ignore-scripts: argon2 y sharp traen binarios precompilados (igual que el CI).
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# ---------------------------------------------------------------- build (compila tests y app)
FROM base AS build
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY scripts ./scripts
COPY test ./test
RUN npm run build

# ---------------------------------------------------------------- test (suite completa)
# Corre con el UID/GID del usuario del host: el código se monta como bind mount y el compilador
# escribe dist/ dentro de él. Sin esto, los artefactos quedarían con propietario root en la
# máquina anfitriona y el usuario ya no podría borrarlos ni recompilar con `npm` fuera del contenedor.
FROM base AS test
ARG UID=1000
ARG GID=1000
ENV npm_config_cache=/tmp/npm-cache
RUN groupadd -g "${GID}" runner 2>/dev/null || true \
 && useradd -u "${UID}" -g "${GID}" -M -s /bin/bash runner 2>/dev/null || true
COPY . .
RUN chown -R "${UID}:${GID}" /app
USER ${UID}:${GID}
CMD ["npm", "test"]

# ---------------------------------------------------------------- runtime (sin devDependencies)
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production \
    npm_config_update_notifier=false \
    npm_config_fund=false \
    npm_config_audit=false
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Solo lo que la aplicación lee en tiempo de ejecución (`config.root` = /app).
COPY --from=build /app/dist ./dist
COPY views ./views
COPY public ./public

# Carpeta de archivos fuera del código (la base solo guarda metadatos).
RUN mkdir -p /var/lib/semibague && chown -R node:node /var/lib/semibague /app

USER node
EXPOSE 3000

# /health/live responde sin tocar la base de datos.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "--enable-source-maps", "dist/src/main.js"]
