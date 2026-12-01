# Web app built for same-origin use behind Caddy: REST at /api/v1, LangGraph
# at /langgraph (see deploy/Caddyfile). Build context: the repository root.
FROM node:22-alpine AS build
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN VITE_API_URL= VITE_LANGGRAPH_URL=/langgraph npm run build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
