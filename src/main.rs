mod handler;
mod models;
mod room;

use std::net::SocketAddr;
use axum::{routing::get, Router};
use tower_http::{
    cors::CorsLayer,
    services::ServeDir,
    trace::TraceLayer,
};
use tracing::info;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use handler::ws_handler;
use room::AppState;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    // Initialize structured tracing/logging
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "oxidraw=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    // Global in-memory room & whiteboard state
    let state = AppState::new();

    // Static assets directory for HTML, CSS, and JS
    let serve_dir = ServeDir::new("static").append_index_html_on_directories(true);

    // Build the Axum application router
    let app = Router::new()
        .route("/ws/{room_id}", get(ws_handler))
        .fallback_service(serve_dir)
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    // Read PORT from environment variable (required by Render and cloud hosts), defaulting to 3000 locally
    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(3000);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    info!("🚀 Oxidraw server starting on http://localhost:{port}");

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
