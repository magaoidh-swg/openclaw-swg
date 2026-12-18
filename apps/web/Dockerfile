# The web application and the stack's one entry: the React build served by Caddy, which also
# routes /api and /mcp to the game master service and /studio to the studio service.
#   docker build -t swg-gamemaster-web apps/web
FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
ENV GM_CORE_UPSTREAM=core:8080 GM_STUDIO_UPSTREAM=studio:8090
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz/web || exit 1
