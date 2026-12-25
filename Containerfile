# Сборка идёт только на рабочей машине. На сервер уходят runtime (один раз) и файл /pickgo.
FROM docker.io/oven/bun:1.5.0-alpine AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --production --frozen-lockfile --ignore-scripts
COPY tsconfig.json ./
COPY public public
COPY src src
RUN bun test
RUN NODE_ENV=production bun build --compile --minify --bytecode src/index.tsx --outfile /pickgo

# Меняется редко: при изменении поднимите номер тега в compose.yaml.
FROM docker.io/library/alpine:3.22 AS runtime
RUN apk add --no-cache libstdc++
USER 1000:1000
CMD ["/app/pickgo"]
