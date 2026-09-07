use std::sync::Arc;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, State,
    },
    response::Response,
};
use futures::{SinkExt, StreamExt};
use tracing::{error, info};
use uuid::Uuid;

use crate::models::{ClientMessage, ServerMessage};
use crate::room::AppState;

/// Upgrades HTTP request to WebSocket connection for a given room ID
pub async fn ws_handler(
    Path(room_id): Path<String>,
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> Response {
    ws.on_upgrade(move |socket| handle_socket(socket, room_id, state))
}

/// Handles incoming and outgoing messages for a single WebSocket client
async fn handle_socket(socket: WebSocket, room_id: String, state: AppState) {
    let client_id = Uuid::new_v4().to_string();
    info!("Client {client_id} connected to room '{room_id}'");

    let room_arc = state.get_or_create_room(&room_id).await;

    // Retrieve canvas history and get broadcast subscriber
    let (initial_elements, tx) = {
        let room = room_arc.read().await;
        (room.elements.clone(), room.tx.clone())
    };
    let mut rx = tx.subscribe();

    let (mut ws_sender, mut ws_receiver) = socket.split();

    // 1. Send initial canvas synchronization to this new client
    let sync_msg = ServerMessage::RoomSync {
        room_id: room_id.clone(),
        your_id: client_id.clone(),
        elements: initial_elements,
    };
    if let Ok(json) = serde_json::to_string(&sync_msg) {
        if let Err(e) = ws_sender.send(Message::Text(json.into())).await {
            error!("Failed to send initial RoomSync to {client_id}: {e}");
            return;
        }
    }

    // 2. Spawn a task to forward broadcast messages to this client's WebSocket
    let mut send_task = tokio::spawn(async move {
        while let Ok(msg_text) = rx.recv().await {
            if ws_sender.send(Message::Text(msg_text.into())).await.is_err() {
                break;
            }
        }
    });

    // 3. Receive and process messages from this client
    let tx_clone = tx.clone();
    let client_id_clone = client_id.clone();
    let room_arc_clone = Arc::clone(&room_arc);

    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = ws_receiver.next().await {
            let text = match msg {
                Message::Text(t) => t.to_string(),
                Message::Close(_) => break,
                _ => continue,
            };

            let client_msg: ClientMessage = match serde_json::from_str(&text) {
                Ok(m) => m,
                Err(e) => {
                    error!("Error parsing client message: {e}");
                    continue;
                }
            };

            match client_msg {
                ClientMessage::AddElement { element } => {
                    // Update room history
                    {
                        let mut room = room_arc_clone.write().await;
                        room.add_element(element.clone());
                    }
                    // Broadcast to all peers in the room
                    let outgoing = ServerMessage::ElementAdded { element };
                    if let Ok(json) = serde_json::to_string(&outgoing) {
                        let _ = tx_clone.send(json);
                    }
                }
                ClientMessage::DeleteElement { id } => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.delete_element(&id);
                    }
                    let outgoing = ServerMessage::ElementDeleted { id };
                    if let Ok(json) = serde_json::to_string(&outgoing) {
                        let _ = tx_clone.send(json);
                    }
                }
                ClientMessage::ClearRoom => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.clear();
                    }
                    let outgoing = ServerMessage::RoomCleared;
                    if let Ok(json) = serde_json::to_string(&outgoing) {
                        let _ = tx_clone.send(json);
                    }
                }
                ClientMessage::CursorMove { x, y, name, color } => {
                    // Live cursor position is transient: broadcast immediately without persisting
                    let outgoing = ServerMessage::PeerCursor {
                        id: client_id_clone.clone(),
                        name,
                        color,
                        x,
                        y,
                    };
                    if let Ok(json) = serde_json::to_string(&outgoing) {
                        let _ = tx_clone.send(json);
                    }
                }
                ClientMessage::ImportElements { elements } => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.replace_elements(elements.clone());
                    }
                    let outgoing = ServerMessage::ElementsReplaced { elements };
                    if let Ok(json) = serde_json::to_string(&outgoing) {
                        let _ = tx_clone.send(json);
                    }
                }
            }
        }
    });

    // If either task completes (e.g. client disconnects or socket closes), abort the other
    tokio::select! {
        _ = (&mut send_task) => recv_task.abort(),
        _ = (&mut recv_task) => send_task.abort(),
    };

    // Broadcast peer disconnect event so peers remove their remote cursor tag
    info!("Client {client_id} disconnected from room '{room_id}'");
    let disconnect_msg = ServerMessage::PeerDisconnected {
        id: client_id.clone(),
    };
    if let Ok(json) = serde_json::to_string(&disconnect_msg) {
        let _ = tx.send(json);
    }
}
