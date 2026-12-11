# ── Front : construit une fois, servi par le backend ────────────────
FROM node:22-alpine AS front
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js tailwind.config.js postcss.config.js ./
COPY public ./public
COPY src ./src
COPY shared ./shared
RUN npm run build

# ── Dépendances du backend (production seulement) ───────────────────
FROM node:22-alpine AS deps
WORKDIR /srv/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ── Image finale ────────────────────────────────────────────────────
FROM node:22-alpine
ENV NODE_ENV=production TZ=Europe/Paris \
    HOST=0.0.0.0 PORT=8080 SERVE_FRONT=true DB_PATH=/data/distributeurs.db
# Correctifs Alpine, et npm/corepack retirés : inutiles à l'exécution (moins de surface, scan Trivy propre)
RUN apk upgrade --no-cache && apk add --no-cache tzdata \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && mkdir /data && chown node:node /data
WORKDIR /srv
COPY --from=deps /srv/backend/node_modules ./backend/node_modules
COPY backend/package.json ./backend/
COPY backend/app.js backend/server.js ./backend/
COPY backend/config ./backend/config
COPY backend/db ./backend/db
COPY backend/lib ./backend/lib
COPY backend/middleware ./backend/middleware
COPY backend/routes ./backend/routes
COPY backend/services ./backend/services
COPY backend/mcp ./backend/mcp
COPY backend/scripts ./backend/scripts
COPY shared ./shared
COPY --from=front /src/dist ./dist
USER node
WORKDIR /srv/backend
EXPOSE 8080
CMD ["node", "--disable-warning=ExperimentalWarning", "server.js"]
