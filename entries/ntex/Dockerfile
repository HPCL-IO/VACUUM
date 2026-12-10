FROM rust:1.100.1 AS build
WORKDIR /app
ENV RUSTFLAGS="-C target-cpu=native"
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked && cp target/release/vacuum-ntex /server

FROM scratch
COPY --from=build /server /out/server
