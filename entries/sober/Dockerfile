FROM ghcr.io/sober-lang/sober:0.7.8 AS build
WORKDIR /app
COPY main.sober ./
RUN sober build main.sober -o /server

FROM scratch
COPY --from=build /server /out/server
