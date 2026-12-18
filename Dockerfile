# The MCP server: one image, the driver chosen with SWG_MCP_DRIVER.
#   docker build -t swg-gamemaster .
#   docker run -e SWG_MCP_TOKEN=... -e SWG_MCP_SERVER_CONTAINER=... -v /var/run/docker.sock:/var/run/docker.sock swg-gamemaster
# The Bun version is pinned here, in .github/workflows/ (bun-version) and in docs/mcp-server.md: tests/bun-version.test.ts keeps them the same.
FROM oven/bun:1.4.5-alpine AS build
WORKDIR /src
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM oven/bun:1.4.5-alpine
WORKDIR /app
COPY --from=build /src/dist/ ./
ENV SWG_MCP_DRIVER=swg-source \
    SWG_MCP_PORT=8080 \
    SWG_MCP_STATE_DIR=/state
VOLUME /state
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -q -O /dev/null "http://127.0.0.1:${SWG_MCP_PORT}/healthz" || exit 1
# Root, because the drivers reach the game through the Docker socket.
CMD ["sh", "-c", "exec bun /app/${SWG_MCP_DRIVER}-mcp.mjs"]
