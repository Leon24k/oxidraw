# 🦀 Oxidraw

> **High-Performance Real-Time Collaborative Vector Whiteboard in Rust**

Oxidraw is an open-source collaborative whiteboard and diagramming tool built with a high-throughput **Rust** backend (Axum, Tokio, WebSockets) and a responsive, glassmorphic canvas frontend.

[![Rust](https://img.shields.io/badge/rust-2024_edition-orange.svg)](https://www.rust-lang.org)
[![Axum](https://img.shields.io/badge/axum-0.8-blue.svg)](https://github.com/tokio-rs/axum)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

---

## ✨ Features

- ⚡ **Native Rust Backend**: Ultra-low memory footprint (<25 MB), sub-millisecond delivery via zero-copy `Arc<str>` Tokio broadcast channels with automatic client echo suppression.
- 🔗 **Multi-Room Collaboration**: Instant collaboration rooms via URL hashes (e.g. `/#room=design-sprint`). Share links with a single click.
- 🖐️ **Infinite Canvas Navigation**: Pan freely in any direction (`Space + Drag` or middle mouse click) and zoom smoothly from 10% to 500% (`Mouse Wheel` or bottom dock controls) with dynamic hardware-accelerated dot grid scaling.
- ↩️ **Full Undo & Redo History**: Seamlessly undo (`Ctrl+Z` / `Cmd+Z`) and redo (`Ctrl+Y` / `Ctrl+Shift+Z`) strokes, shapes, erasures, and room clears, automatically synchronized with peers.
- 🎉 **Multiplayer Floating Emoji Reactions**: Express yourself during live design sessions with interactive reactions (❤️, 🔥, 👍, 🎉, 🚀, 😂, 💡, 💩) with floating drift physics, name tags, and hotkeys (keys `1`–`8`).
- 🛢️ **Design & Diagram Stencil Library**:
  - **Database**: Cylindrical SQL / storage data layer components.
  - **UI Card**: Component and window mockups with header title bars and control dots.
  - **Cloud**: Cloud infrastructure and API service nodes.
  - **Sticky Notes**: Annotation cards with realistic folded corner flaps.
  - **Diamond**: Flowchart decision and branching blocks.
  - **Callout**: Speech bubbles for design feedback and documentation.
  - **Star**: Priority and feature markers.
- ✏️ **Vector Drawing Suite**: Freehand Pen (P), Rectangle (R), Circle (O), Straight Line (L), Arrow (A), Text (T), and Eraser (E).
- 🎨 **Modern Dark UI**: Curated color swatches, custom hex color picker, stroke width presets (thin, medium, bold), and fill modes (none, tint, solid).
- 💾 **Save, Import & Export**:
  - **JSON (`.oxidraw`)**: Save and restore full vector canvas state anytime.
  - **PNG Image**: One-click high-resolution canvas snapshot download.
- 👥 **Multiplayer Live Cursors**: See peer cursors tracking smoothly across the canvas in world space with customized color tags and avatar names.

---

## 🏗️ Architecture

```
oxidraw/
├── Cargo.toml          # Rust dependencies & configuration
├── src/
│   ├── main.rs         # Server entry point, TCP listener & routing
│   ├── models.rs       # Serde protocol messages & DrawElement structs
│   ├── room.rs         # In-memory RoomManager & broadcast channels
│   └── handler.rs      # WebSocket upgrade & peer fan-out logic
└── static/
    ├── index.html      # Glassmorphic UI layout & floating docks
    ├── style.css       # Design tokens, dot-grid canvas & cursor overlays
    └── app.js          # Retina canvas engine, WebSockets & state machine
```

---

## 🚀 Getting Started

### Prerequisites
- [Rust & Cargo](https://rustup.rs/) (version 1.85+ / 2024 edition)

### Running Locally

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Leon24k/oxidraw-.git
   cd oxidraw-
   ```

2. **Run the development server:**
   ```bash
   cargo run
   ```

3. **Open the whiteboard:**
   Navigate to [http://localhost:3000](http://localhost:3000) in your browser.

4. **Collaborate:**
   Copy the shareable URL and open it in another browser tab to test real-time collaboration and live cursors!

---

## 📦 Tech Stack

- **Server**: [Axum](https://github.com/tokio-rs/axum) + [Tokio](https://tokio.rs) + [Tower HTTP](https://github.com/tower-rs/tower-http)
- **Serialization**: [Serde](https://serde.rs) + [Serde JSON](https://github.com/serde-rs/json)
- **Frontend**: HTML5 Canvas (dual-buffered, high-DPI scaled) + Vanilla JavaScript + Modern CSS
- **Networking**: WebSockets (`axum::extract::ws`)

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
