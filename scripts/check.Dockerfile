# The runner with one entry in it, for scripts/check.sh
ARG ENTRY
FROM vacuum-${ENTRY} AS entry

FROM debian:trixie-slim
ARG ENTRY
RUN apt-get update -qq \
 && apt-get install -yqq --no-install-recommends python3 wrk procps util-linux \
 && rm -rf /var/lib/apt/lists/*
COPY --from=entry /out/ /opt/vacuum/${ENTRY}/
WORKDIR /vacuum
COPY harness/ harness/
COPY entries/ entries/
ENTRYPOINT ["python3", "harness/vacuum.py"]
