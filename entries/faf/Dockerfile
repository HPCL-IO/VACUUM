# TechEmpower's faf build, with one change: the thread count comes from FAF_THREADS
FROM debian:trixie AS src
RUN apt-get update -qq && apt-get install -yqq git ca-certificates
RUN git clone https://github.com/errantmind/faf.git /faf && cd /faf && git checkout 2b1456d3fb492811c173c1c467f656df543ffdc6
RUN sed -i 's/let cpus = unsafe { sysconf(_SC_NPROCESSORS_ONLN) };/let cpus = match std::env::var("FAF_THREADS") { Ok(v) => v.parse::<i64>().unwrap() as _, Err(_) => unsafe { sysconf(_SC_NPROCESSORS_ONLN) } };/' /faf/src/util.rs \
 && grep -q FAF_THREADS /faf/src/util.rs

FROM errantmind/debian-faf:v3 AS build
COPY --from=src /faf /build/faf
WORKDIR /build/app
COPY Cargo.toml .
COPY main.rs src/main.rs
RUN sed -i 's|^faf = .*|faf = { path = "/build/faf" }|' Cargo.toml
ENV CC=/usr/bin/clang-15
ENV CXX=/usr/bin/clang++-15
RUN RUSTFLAGS="-Ctarget-cpu=native -Ztune-cpu=native -Zmutable-noalias=yes -Clink-arg=-fexperimental-new-pass-manager \
   -Clinker=/usr/bin/clang-15 -Clink-arg=-fuse-ld=/usr/bin/ld.lld-15 -Clink-arg=-flto=thin -Clto=thin -Copt-level=3 \
   -Ccodegen-units=1 -Cpanic=abort -Cembed-bitcode=yes -Cforce-frame-pointers=n -Cdebug-assertions=no -Coverflow-checks=no \
   -Ccontrol-flow-guard=no -Clink-dead-code=no -Zno-parallel-llvm" \
   /root/.cargo/bin/cargo build --release --target x86_64-unknown-linux-gnu -Zbuild-std=panic_abort,core,std,alloc,proc_macro,compiler_builtins \
 && cp target/x86_64-unknown-linux-gnu/release/faf-ex /server

FROM scratch
COPY --from=build /server /out/server
