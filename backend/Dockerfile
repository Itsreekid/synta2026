# ─── Stage 1: Install dependencies ───────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app

# Copy package files and install only production dependencies
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev

# ─── Stage 2: Build student CSS (Tailwind + Preline are dev dependencies) ─────
FROM node:20-alpine AS assets
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci
# Only what the Tailwind content scan and build need.
COPY backend/tailwind.config.cjs ./
COPY backend/styles ./styles
COPY backend/views ./views
COPY backend/public/js ./public/js
RUN npm run build:css

# ─── Stage 3: Code Pratique Ensemble browser bundle (pinned packages; served only where Ensemble is configured) ───
FROM node:22-alpine AS ensemble
WORKDIR /collaboration
COPY collaboration/package.json collaboration/package-lock.json ./
RUN npm ci
COPY collaboration/build.mjs collaboration/editor.mjs collaboration/room-editor.mjs collaboration/room-runner.mjs collaboration/checkpoint.mjs ./
RUN node build.mjs

# ─── Stage 4: Production image ────────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

# Create a non-root user for security
RUN addgroup --system --gid 1001 nodejs \
    && adduser --system --uid 1001 synta

# Copy production node_modules from deps stage
COPY --from=deps /app/node_modules ./node_modules

# Copy the rest of the backend source code
COPY backend/ ./
COPY database/migrations/ ./database/migrations/
# Freshly compiled stylesheet always replaces any copy that came with the source tree.
COPY --from=assets /app/public/css/student-ui.css ./public/css/student-ui.css
# Only the room editor bundle (no local fixture app, seed data or relay code) — see routes/practice-ensemble-api.js.
COPY --from=ensemble /collaboration/dist/room-editor-v2.js /collaboration/dist/room-editor-v2.js

USER synta

EXPOSE 3000

CMD ["sh", "-c", "npm run migrate && npm start"]
