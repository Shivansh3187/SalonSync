FROM node:24-bookworm-slim AS dependencies
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts
FROM node:24-bookworm-slim AS api
WORKDIR /app
ENV NODE_ENV=production STATE_DIR=/app/state
COPY --from=dependencies /app/node_modules ./node_modules
COPY server ./server
COPY docs/openapi.json ./docs/openapi.json
RUN mkdir -p /app/state && chown node:node /app/state
USER node
EXPOSE 4000
CMD ["node","server/start.js"]
