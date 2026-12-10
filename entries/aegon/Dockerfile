# Aegon builds on Arch, as upstream and its HttpArena entry build it. Arch is
# rolling, so the packages come from the Arch Linux Archive as of one day.
FROM archlinux:base-devel-20261206.0.635019 AS build
RUN echo 'Server = https://archive.archlinux.org/repos/2026/12/09/$repo/os/$arch' > /etc/pacman.d/mirrorlist \
 && pacman -Syyuu --noconfirm --needed cmake ninja git liburing glaze openssl libdeflate brotli sqlite \
    postgresql-libs libngtcp2 libnghttp3 protobuf jemalloc
COPY pbuf.patch /src/
ARG COMMIT=d8e14c653abea37961537cd34608c805161bfc23
RUN git clone https://github.com/UdayKhare09/Aegon.git /src/aegon && git -C /src/aegon checkout $COMMIT \
 && git -C /src/aegon apply /src/pbuf.patch
WORKDIR /src/aegon
RUN cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_INTERPROCEDURAL_OPTIMIZATION=ON \
    -DAEGON_BUILD_TESTS=OFF -DAEGON_BUILD_SAMPLES=OFF -DAEGON_BUILD_BENCHMARKS=OFF -DCMAKE_INSTALL_PREFIX=/usr/local \
 && cmake --build build -j"$(nproc)" && cmake --install build
WORKDIR /app
COPY CMakeLists.txt main.cpp server ./
RUN cmake -B build -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_INTERPROCEDURAL_OPTIMIZATION=ON \
 && cmake --build build
# the binary, the libraries it and jemalloc link, Arch's loader, and the script that starts them
RUN mkdir -p /out/lib && cp build/aegon /out/ && install -m 755 server /out/server \
 && cp -L /usr/lib/libjemalloc.so.2 /out/lib/ \
 && for b in /out/aegon /out/lib/libjemalloc.so.2; do LD_LIBRARY_PATH=/usr/local/lib ldd "$b"; done \
  | awk '$2 == "=>" && $3 ~ /^\// {print $3} $1 ~ /^\// {print $1}' | sort -u | xargs -I{} cp -L {} /out/lib/ \
 && ls -la /out /out/lib

FROM scratch
COPY --from=build /out/ /out/
