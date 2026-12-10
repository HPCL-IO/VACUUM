# Tachyon from its public repo, at the commit the published numbers were taken with
FROM rust:1.100.1 AS build
ARG COMMIT=34d6e7269c0c0c9679a831b51ea2f7d798e79492
RUN git clone https://github.com/TachyonConcepts/TachyonConcept.git /src && git -C /src checkout $COMMIT
WORKDIR /src
RUN cargo build --release --locked && cp target/release/tachyon /server

FROM scratch
COPY --from=build /server /out/server
