FROM node:24.15.0-bookworm-slim AS build
WORKDIR /app/mobile
COPY mobile/package*.json ./
RUN npm ci --no-audit --no-fund
COPY mobile/ ./
ENV EXPO_PUBLIC_AHA_PORTFOLIO=1 EXPO_PUBLIC_AHA_UNIFIED_WEB=1 EXPO_PUBLIC_AHA_SCENE=layered
RUN npx expo export --platform web

FROM node:24.15.0-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/ ./server/
COPY --from=build /app/mobile/mockRepliesZh.json ./mobile/
COPY --from=build /app/mobile/dist/ ./mobile/dist/
ENV AHA_WEB_REQUIRE_REAL=1 AHA_WEB_REAL=1 AHA_WEB_ADMIN_NANO_USD=1000000000 \
    AHA_WEB_GUEST_NANO_USD=0 AHA_WEB_VOICE_NANO_USD_PER_SECOND=33000
USER node
CMD ["node","server/startPortfolio.mjs"]
