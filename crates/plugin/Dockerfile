# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:26-trixie-slim AS web
WORKDIR /web
COPY package.json pnpm-lock.yaml ./
RUN npm install --global --allow-scripts=pnpm "$(node -p 'require("./package.json").packageManager')" \
    && pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.plugin.config.ts ./
COPY src ./src
COPY crates/plugin/web ./crates/plugin/web
COPY src-tauri/icons/logo.svg ./src-tauri/icons/logo.svg
RUN pnpm exec vite build --config vite.plugin.config.ts

FROM --platform=$BUILDPLATFORM rust:1.100-slim-bookworm AS plugin
ARG BUILDARCH TARGETARCH
ENV CARGO_TARGET_DIR=/bookworm
WORKDIR /src/open-robot
RUN case "$TARGETARCH" in \
        amd64) debian=amd64 gcc=x86_64-linux-gnu rust=x86_64-unknown-linux-gnu ;; \
        arm64) debian=arm64 gcc=aarch64-linux-gnu rust=aarch64-unknown-linux-gnu ;; \
        arm) debian=armhf gcc=arm-linux-gnueabihf rust=armv7-unknown-linux-gnueabihf ;; \
        riscv64) debian=riscv64 gcc=riscv64-linux-gnu rust=riscv64gc-unknown-linux-gnu ;; \
        *) echo "there is no build for $TARGETARCH" >&2 && exit 1 ;; \
    esac \
    && echo "$rust" > /triple \
    && mkdir -p .cargo \
    && printf '[build]\ntarget = "%s"\n' "$rust" > .cargo/config.toml \
    && rustup target add "$rust" \
    && apt-get update \
    && apt-get install -y --no-install-recommends make perl \
    && if [ "$BUILDARCH" != "$TARGETARCH" ]; then \
        apt-get install -y --no-install-recommends "gcc-$(echo "$gcc" | tr _ -)" "libc6-dev-$debian-cross" \
        && printf '[target.%s]\nlinker = "%s-gcc"\n' "$rust" "$gcc" >> .cargo/config.toml; \
    fi
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY src-tauri/Cargo.toml ./src-tauri/Cargo.toml
COPY src-tauri/src ./src-tauri/src
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/bookworm \
    cargo build --release --locked -p open-robot-plugin \
    && install -D "/bookworm/$(cat /triple)/release/open-robot-plugin" /package/bin/open-robot
COPY crates/plugin/open-home.json THIRD-PARTY-LICENSES.txt LICENSE-MIT LICENSE-APACHE /package/
COPY --from=web /web/dist-plugin /package/web
RUN case "$TARGETARCH" in amd64) arch=x86_64 ;; arm64) arch=aarch64 ;; *) arch="$TARGETARCH" ;; esac \
    && mkdir /out \
    && tar -czf "/out/open-robot-open-home-linux-$arch.tar.gz" -C /package .

FROM scratch
COPY --from=plugin /out /
