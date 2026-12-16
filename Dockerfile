# The MCP server: one image, the driver chosen with SWG_MCP_DRIVER.
#   docker build -t swg-gamemaster .
#   docker run -e SWG_MCP_TOKEN=... -e SWG_MCP_SERVER_CONTAINER=... -v /var/run/docker.sock:/var/run/docker.sock swg-gamemaster
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=build /src/dist/ ./
ENV SWG_MCP_DRIVER=swg-source \
    SWG_MCP_PORT=8080 \
    SWG_MCP_STATE_DIR=/state
VOLUME /state
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -q -O /dev/null "http://127.0.0.1:${SWG_MCP_PORT}/healthz" || exit 1
# Root, because the drivers reach the game through the Docker socket.
CMD ["sh", "-c", "exec node /app/${SWG_MCP_DRIVER}-mcp.mjs"]
