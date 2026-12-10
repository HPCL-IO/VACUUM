FROM debian:trixie AS build
RUN apt-get update -qq \
 && apt-get install -yqq --no-install-recommends ca-certificates curl git gcc libc6-dev liburing-dev
ARG GOOSE=v2026.3
ARG GOOSE_SHA256=06ac30284338269d3996d457412bf4f2b47c1f9a5601de65b6317187fe78d5c9
RUN curl -fsSL -o /tmp/goose.tar.gz "https://github.com/aardappel/goose/releases/download/$GOOSE/goose-$GOOSE-linux-x64.tar.gz" \
 && echo "$GOOSE_SHA256  /tmp/goose.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/goose.tar.gz -C /opt
WORKDIR /app
COPY cc server.goose uring.patch ./
# fetch the packages, patch goose-http's io_uring shim for the reference kernel, build
RUN chmod +x cc && G=/opt/goose-$GOOSE-linux-x64/goose \
 && $G fetch server.goose \
 && git -C /root/.goose/pkg/github.com/kaitk/goose-http/v0.5.12 apply /app/uring.patch \
 && $G build --offline --cc /app/cc --standalone -o /server server.goose

FROM scratch
COPY --from=build /server /out/server
