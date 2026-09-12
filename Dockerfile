# Stage 1: Build the Rust release binary
FROM rust:1.85-slim AS builder

WORKDIR /usr/src/oxidraw

# Pre-cache dependencies layer
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && \
    cargo build --release && \
    rm -rf src

# Copy real source code and compile
COPY src ./src
RUN touch src/main.rs && cargo build --release

# Stage 2: Lightweight runtime container
FROM debian:bookworm-slim

WORKDIR /app

# Install CA certificates for TLS/HTTPS
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Copy binary and static frontend assets
COPY --from=builder /usr/src/oxidraw/target/release/oxidraw /app/oxidraw
COPY static /app/static

ENV PORT=3000
EXPOSE 3000

CMD ["/app/oxidraw"]
