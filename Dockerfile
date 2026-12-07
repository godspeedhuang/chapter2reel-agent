# Container for Cloud Run (see infra/README.md). Built with Cloud Build by
# infra/scripts/build-image.sh from the committed HEAD. Local build:
#   docker build --platform linux/amd64 -t <image> .
FROM node:22-slim AS deps
WORKDIR /app
RUN npm install -g pnpm@10
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
# next build loads route modules, and lib/agent creates the Vertex client at
# load time, so it needs a project id. No credentials are used during the
# build; Cloud Run sets the real values at runtime.
ENV NEXT_TELEMETRY_DISABLED=1 \
    GOOGLE_CLOUD_PROJECT=the-ai-edge-final-project \
    GOOGLE_CLOUD_LOCATION=global
RUN pnpm build

FROM node:22-slim AS run
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm install -g pnpm@10
COPY --from=build /app/package.json /app/pnpm-lock.yaml ./
# Full node_modules (not --prod) so next.config.ts loads without surprises.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/next.config.ts ./next.config.ts
COPY --from=build /app/samples ./samples
# Background music library (lib/media/music-sources.ts reads bgm/library.json at run time).
COPY --from=build /app/bgm ./bgm

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=8080 \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    DATA_DIR=/mnt/data
# Runs as root so it can write to the GCS volume Cloud Run mounts at /mnt/data.
EXPOSE 8080
CMD ["pnpm", "start", "-H", "0.0.0.0", "-p", "8080"]
