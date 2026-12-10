# Tachyon from its public repo, at the commit the published numbers were taken with
FROM rust:1.100.1 AS build
ARG COMMIT=8f591eb345729a1d8f3789ab17685b7a85e19985
RUN git clone https://github.com/TachyonConcepts/TachyonConcept.git /src && git -C /src checkout $COMMIT
WORKDIR /src
RUN cargo build --release --locked && cp target/release/tachyon /server

FROM scratch
COPY --from=build /server /out/server
