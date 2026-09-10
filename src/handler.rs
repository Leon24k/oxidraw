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
use crate::room::{AppState, BroadcastMsg};

/// Upgrades HTTP request to WebSocket connection for a given room ID
pub async fn ws_handler(
    Path(room_id): Path<String>,
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
) -> Response {
    ws.on_upgrade(move |socket| handle_socket(socket, room_id, state))
}

/// Helper to serialize and fan out a ServerMessage using zero-copy Arc<str>
/// with optional echo suppression for the sender.
fn broadcast_msg(
    tx: &tokio::sync::broadcast::Sender<BroadcastMsg>,
    msg: &ServerMessage,
    sender_id: Option<Arc<str>>,
) {
    if let Ok(json) = serde_json::to_string(msg) {
        let payload: Arc<str> = json.into();
        let _ = tx.send(BroadcastMsg { sender_id, payload });
    }
}

/// Handles incoming and outgoing messages for a single WebSocket client
async fn handle_socket(socket: WebSocket, room_id: String, state: AppState) {
    let client_id: Arc<str> = Uuid::new_v4().to_string().into();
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
        your_id: client_id.to_string(),
        elements: initial_elements,
    };
    if let Ok(json) = serde_json::to_string(&sync_msg) {
        if let Err(e) = ws_sender.send(Message::Text(json.into())).await {
            error!("Failed to send initial RoomSync to {client_id}: {e}");
            return;
        }
    }

    // 2. Spawn a task to forward broadcast messages to this client's WebSocket
    let client_id_for_send = Arc::clone(&client_id);
    let mut send_task = tokio::spawn(async move {
        while let Ok(msg) = rx.recv().await {
            // Echo suppression: skip echoing back to the author of this message
            if let Some(ref sender) = msg.sender_id {
                if sender == &client_id_for_send {
                    continue;
                }
            }
            if ws_sender.send(Message::Text(msg.payload.as_ref().into())).await.is_err() {
                break;
            }
        }
    });

    // 3. Receive and process messages from this client
    let tx_clone = tx.clone();
    let client_id_clone = Arc::clone(&client_id);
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
                    // Broadcast to all peers with zero-copy and echo suppression
                    let outgoing = ServerMessage::ElementAdded { element };
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
                }
                ClientMessage::DeleteElement { id } => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.delete_element(&id);
                    }
                    let outgoing = ServerMessage::ElementDeleted { id };
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
                }
                ClientMessage::ClearRoom => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.clear();
                    }
                    let outgoing = ServerMessage::RoomCleared;
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
                }
                ClientMessage::CursorMove { x, y, name, color } => {
                    // Live cursor position is transient: broadcast immediately without persisting
                    let outgoing = ServerMessage::PeerCursor {
                        id: client_id_clone.to_string(),
                        name,
                        color,
                        x,
                        y,
                    };
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
                }
                ClientMessage::ImportElements { elements } => {
                    {
                        let mut room = room_arc_clone.write().await;
                        room.replace_elements(elements.clone());
                    }
                    let outgoing = ServerMessage::ElementsReplaced { elements };
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
                }
                ClientMessage::EmojiReaction { emoji, x, y } => {
                    // Ephemeral floating reaction: broadcast to peers without persisting
                    let outgoing = ServerMessage::PeerEmojiReaction {
                        id: client_id_clone.to_string(),
                        emoji,
                        x,
                        y,
                    };
                    broadcast_msg(&tx_clone, &outgoing, Some(Arc::clone(&client_id_clone)));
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
        id: client_id.to_string(),
    };
    broadcast_msg(&tx, &disconnect_msg, None);
}
