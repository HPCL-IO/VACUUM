# The runner: every entry's binary, wrk, perf and the harness in one image.
# scripts/build.sh builds the vacuum-<entry> images first.
FROM debian:trixie-slim
RUN apt-get update -qq \
 && apt-get install -yqq --no-install-recommends python3 wrk linux-perf procps util-linux \
 && rm -rf /var/lib/apt/lists/*
COPY --from=vacuum-tachyon /out/ /opt/vacuum/tachyon/
COPY --from=vacuum-faf /out/ /opt/vacuum/faf/
COPY --from=vacuum-libreactor /out/ /opt/vacuum/libreactor/
COPY --from=vacuum-pico /out/ /opt/vacuum/pico/
COPY --from=vacuum-viltrum /out/ /opt/vacuum/viltrum/
COPY --from=vacuum-ntex /out/ /opt/vacuum/ntex/
COPY --from=vacuum-sober /out/ /opt/vacuum/sober/
COPY --from=vacuum-valk /out/ /opt/vacuum/valk/
COPY --from=vacuum-plod /out/ /opt/vacuum/plod/
COPY --from=vacuum-aegon /out/ /opt/vacuum/aegon/
WORKDIR /vacuum
COPY harness/ harness/
COPY entries/ entries/
ENTRYPOINT ["python3", "harness/vacuum.py"]
