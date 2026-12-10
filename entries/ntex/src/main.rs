// ntex::web with two routes, set up the way its HttpArena entry sets it up:
// mimalloc, one SO_REUSEPORT listener per worker, a worker per CPU it may use.
use ntex::http::HttpService;
use ntex::http::header::{HeaderValue, SERVER};
use ntex::server::LoadBalancing;
use ntex::web::{self, App, HttpResponse};
use serde::Serialize;

#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

#[derive(Serialize)]
struct Message {
    message: &'static str,
}

async fn plaintext() -> HttpResponse {
    HttpResponse::Ok()
        .header(SERVER, HeaderValue::from_static("ntex"))
        .content_type("text/plain")
        .body("Hello, World!")
}

async fn json() -> HttpResponse {
    HttpResponse::Ok()
        .header(SERVER, HeaderValue::from_static("ntex"))
        .json(&Message { message: "Hello, World!" })
}

#[ntex::main]
async fn main() -> std::io::Result<()> {
    ntex::server::build()
        .backlog(4096)
        .load_balancing(LoadBalancing::Reuseport)
        .bind("http", "0.0.0.0:8080", ntex::SharedCfg::default(), async |_| {
            HttpService::new(
                App::new()
                    .service(web::resource("/plaintext").route(web::get().to(plaintext)))
                    .service(web::resource("/json").route(web::get().to(json))),
            )
        })?
        .run()
        .await
}
