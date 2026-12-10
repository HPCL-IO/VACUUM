FROM debian:trixie AS build
RUN apt-get update -qq && apt-get install -yqq gcc libc6-dev
WORKDIR /build
COPY . .
RUN gcc -std=gnu11 -O3 -march=native -flto -o /server pico.c picoev/src/picoev_epoll.c picohttpparser/picohttpparser.c -lpthread

FROM scratch
COPY --from=build /server /out/server
