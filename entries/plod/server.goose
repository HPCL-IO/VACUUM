// Plod with two routes. goose-http writes Server: goose and Date; WORKERS
// sets the worker count, one io_uring loop each.
import std;
import os;
import http from "github.com/kaitk/goose-http@v0.5.12";
import plod from "github.com/kaitk/plod@v0.5.9";

// The object /json serializes for each request.
struct Message { message: const u8[:] }

fn format(out: u8[>..]&, m: const Message&) { plod::format_fields(out, m); }

fn handle(cx) {
    plod::routes(cx) { cx =>
        plod::get(cx, "/plaintext") { plod::text(cx, 200, "Hello, World!"); };
        plod::get(cx, "/json") { plod::json(cx, 200, Message { message: "Hello, World!" }); };
    };
}

thread_fn worker(cfg: http::Config) {
    let e = plod::serve(cfg) { cx => handle(cx) };
    if e.code != 0 { http::report(e); }
}

fn main() {
    http::exit_on_error(http::stop_on_signals());
    var cfg = http::Config { port: 8080, .. };
    var w: u8[>..] = [];
    if env("WORKERS", w) {
        let n, ok = parse_int(trim(w));
        if ok { cfg.workers = n; }
    }
    http::run(cfg, worker);
}
