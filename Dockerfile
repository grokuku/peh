# ==========================================
# STAGE 1 : Build du Frontend (React)
# ==========================================
FROM node:22 AS frontend-builder
WORKDIR /app/frontend

COPY app/package*.json ./
RUN npm install

COPY app/ .
RUN npm run build

# ==========================================
# STAGE 2 : Build du Backend (Node)
# ==========================================
FROM node:22 AS backend-builder
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm install

COPY backend/ .

RUN npx prisma generate
RUN npm run build

# ==========================================
# STAGE 3 : Image Finale (Production)
# ==========================================
FROM node:22-slim
WORKDIR /app

# Install FFmpeg, OpenSSL, and Docker CLI to allow communication with Pouille-encoder
RUN apt-get update && apt-get install -y ffmpeg openssl libc6 docker.io && rm -rf /var/lib/apt/lists/*

COPY backend/package*.json ./
RUN npm install --omit=dev

COPY --from=backend-builder /app/backend/dist ./dist
COPY --from=backend-builder /app/backend/node_modules/.prisma ./node_modules/.prisma
COPY --from=backend-builder /app/backend/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=backend-builder /app/backend/prisma ./prisma
COPY --from=backend-builder /app/backend/prisma.config.ts ./prisma.config.ts

COPY --from=frontend-builder /app/frontend/dist ./public

ENV NODE_ENV=production

ARG GIT_COMMIT
ARG VERSION
LABEL org.opencontainers.image.revision=$GIT_COMMIT
LABEL org.opencontainers.image.version=$VERSION

EXPOSE 3000

CMD ["node", "dist/index.js"]