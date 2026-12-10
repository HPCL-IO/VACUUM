FROM debian:trixie AS build
RUN apt-get update -qq \
 && apt-get install -yqq --no-install-recommends ca-certificates curl gcc libc6-dev
ARG VALK=0.10.8
ARG VALK_SHA256=5d7b321bcc2c5a29e2f85568b4e0c0b3edf8e2ae9185dfc02014820ea381927c
RUN curl -fsSL -o /tmp/valk.tar.gz "https://files.valk-cdn.dev/releases/valk/$VALK/valk-$VALK-linux-x64.tar.gz" \
 && echo "$VALK_SHA256  /tmp/valk.tar.gz" | sha256sum -c - \
 && mkdir /opt/valk && tar -xzf /tmp/valk.tar.gz -C /opt/valk
ENV PATH="/opt/valk:${PATH}"
WORKDIR /app
COPY valk.json ./
COPY src ./src
RUN valk build src -o /server --release --static

FROM scratch
COPY --from=build /server /out/server
