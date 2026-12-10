FROM debian:trixie AS build
RUN apt-get update -qq && apt-get install -yqq gcc make git libc6-dev curl unzip ca-certificates
RUN curl -fsSL -o /tmp/v.zip https://github.com/vlang/v/releases/download/0.5.2/v_linux.zip \
 && unzip -q /tmp/v.zip -d /opt && /opt/v/v version
RUN git clone https://github.com/Tuntii/viltrum.git /root/.vmodules/viltrum \
 && cd /root/.vmodules/viltrum && git checkout 208495fa0d00282ff2be9770b94fd2413d0123af
WORKDIR /app
COPY main.v .
RUN /opt/v/v -cc gcc -prod -o /server main.v

FROM scratch
COPY --from=build /server /out/server
