# --- STAGE 1: Build ---
FROM oven/bun:1 AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . .
RUN bun run build

# --- STAGE 2: Production ---
FROM oven/bun:1

WORKDIR /app

COPY --from=builder /app/package.json /app/bun.lock ./
COPY --from=builder /app/dist ./dist

# OCR captcha VinFast chỉ cần binary Linux của onnxruntime-node; bỏ bản macOS/Windows (~220 MB).
RUN bun install --frozen-lockfile --production \
    && rm -rf node_modules/onnxruntime-node/bin/napi-v*/darwin node_modules/onnxruntime-node/bin/napi-v*/win32

ENV NODE_TLS_REJECT_UNAUTHORIZED=0

EXPOSE 3000

CMD ["bun", "dist/main.js"]
