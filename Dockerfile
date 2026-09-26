# ── Etapa 1 · build (workspace completo) ────────────────────────────────
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci
COPY . .
# Compila la SPA (vite → apps/web/dist) y valida tipos del API
RUN npm run build

# ── Etapa 2 · runtime del API (Fastify + tsx) ───────────────────────────
FROM node:22-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json package.json
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/api apps/api
WORKDIR /app/apps/api
EXPOSE 4000
# Al arrancar crea/actualiza el esquema (idempotente) y levanta la API.
# La BD y los adjuntos viven en un volumen (docker-compose: biomed-data → /app/apps/api/data)
CMD ["sh", "-c", "npm run db:push && npx tsx src/server.ts"]

# ── Etapa 3 · SPA estática (nginx, proxy inverso al API) ────────────────
FROM nginx:1.27-alpine AS web
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/conf.d/security-headers.conf
EXPOSE 80