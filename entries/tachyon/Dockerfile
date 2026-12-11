# Tachyon from its public repo, at the commit the published numbers were taken with
FROM rust:1.100.1 AS build
ARG COMMIT=c0fc5df4447f9ddb1c8522c70fec6326c0556eee
RUN git clone https://github.com/TachyonConcepts/TachyonConcept.git /src && git -C /src checkout $COMMIT
WORKDIR /src
RUN cargo build --release --locked && cp target/release/tachyon /server

FROM scratch
COPY --from=build /server /out/server
