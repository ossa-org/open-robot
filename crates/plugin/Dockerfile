# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS web
WORKDIR /web
COPY package.json pnpm-lock.yaml ./
RUN npm install --global --allow-scripts=pnpm "$(node -p 'require("./package.json").packageManager')" \
    && pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.plugin.config.ts ./
COPY src ./src
COPY crates/plugin/web ./crates/plugin/web
RUN pnpm exec vite build --config vite.plugin.config.ts

FROM rust:1.100-slim-trixie AS plugin
RUN apt-get update && apt-get install -y --no-install-recommends make perl
WORKDIR /src/open-robot
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY src-tauri/Cargo.toml ./src-tauri/Cargo.toml
COPY src-tauri/src ./src-tauri/src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/open-robot/target \
    cargo build --release --locked -p open-robot-plugin \
    && install -s -D target/release/open-robot-plugin /package/bin/open-robot
COPY crates/plugin/open-home.json THIRD-PARTY-LICENSES.txt LICENSE-MIT LICENSE-APACHE /package/
COPY --from=web /web/dist-plugin /package/web
ARG TARGETARCH
RUN case "$TARGETARCH" in arm64) arch=aarch64 ;; *) arch=x86_64 ;; esac \
    && mkdir /out \
    && tar -czf "/out/open-robot-open-home-linux-$arch.tar.gz" -C /package .

FROM scratch
COPY --from=plugin /out /
