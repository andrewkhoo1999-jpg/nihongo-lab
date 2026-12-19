FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/app/data/nihongo-lab.sqlite
ENV TTS_CACHE_DIR=/app/data/tts-cache

# Install lightweight native MeCab + IPADIC (~12MB transient RAM vs ~340MB JS dictionary)
# for 100% deterministic, accurate Japanese Kanji -> Hiragana furigana on Render 512MB tier.
RUN apt-get update \
  && apt-get install -y --no-install-recommends mecab mecab-ipadic-utf8 \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/next.config.ts ./next.config.ts

RUN mkdir -p /app/data/tts-cache
VOLUME ["/app/data"]
EXPOSE 3000

CMD ["npm", "run", "start"]
