// Aegon with two routes. Aegon writes Date; the handlers add Server.
// One event loop per CPU in the affinity mask, as its HttpArena entry runs.
#include <aegon/http/Server.h>
#include <glaze/glaze.hpp>
#include <sched.h>
#include <string_view>

using namespace aegon::http;

namespace {

// The object /json serializes for each request.
struct Message {
    std::string_view message;
};

unsigned cpus() {
    cpu_set_t cs;
    CPU_ZERO(&cs);
    if (sched_getaffinity(0, sizeof cs, &cs) == 0 && CPU_COUNT(&cs) > 0)
        return CPU_COUNT(&cs);
    return 1;
}

} // namespace

int main() {
    Server server;
    server.ring_entries(4096);
    server.buffer_pool_entries(2048);
    server.tcp_nodelay(true);

    auto& router = server.router();
    router.get("/plaintext", [](Context& ctx) {
        ctx.res().header("Server", "aegon").text("Hello, World!");
    });
    router.get("/json", [](Context& ctx) {
        ctx.res().header("Server", "aegon").json(Message{"Hello, World!"});
    });

    server.listen(8080, Protocol::H1);
    server.run(cpus());
    return 0;
}
