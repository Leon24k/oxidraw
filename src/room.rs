use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};

use crate::models::DrawElement;

/// Zero-copy broadcast payload sent across Tokio tasks for a room.
/// Holds the pre-serialized JSON string in an Arc<str> and an optional sender ID for echo suppression.
#[derive(Clone, Debug)]
pub struct BroadcastMsg {
    pub sender_id: Option<Arc<str>>,
    pub payload: Arc<str>,
}

/// Represents an active collaborative whiteboard session
#[allow(dead_code)]
pub struct Room {
    pub id: String,
    pub elements: Vec<DrawElement>,
    pub tx: broadcast::Sender<BroadcastMsg>,
}

impl Room {
    pub fn new(id: String) -> Self {
        // Broadcast channel with capacity of 512 messages
        let (tx, _rx) = broadcast::channel(512);
        Self {
            id,
            elements: Vec::new(),
            tx,
        }
    }

    /// Add a new element to canvas history
    pub fn add_element(&mut self, element: DrawElement) {
        self.elements.push(element);
    }

    /// Delete an element by ID
    pub fn delete_element(&mut self, element_id: &str) {
        self.elements.retain(|e| e.id != element_id);
    }

    /// Clear all elements
    pub fn clear(&mut self) {
        self.elements.clear();
    }

    /// Replace all elements (used during file import)
    pub fn replace_elements(&mut self, new_elements: Vec<DrawElement>) {
        self.elements = new_elements;
    }
}

/// Global shared state managing all active rooms
#[derive(Clone)]
pub struct AppState {
    rooms: Arc<RwLock<HashMap<String, Arc<RwLock<Room>>>>>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            rooms: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Retrieve an existing room or create a new one on demand
    pub async fn get_or_create_room(&self, room_id: &str) -> Arc<RwLock<Room>> {
        let mut rooms = self.rooms.write().await;
        if let Some(room) = rooms.get(room_id) {
            Arc::clone(room)
        } else {
            let room = Arc::new(RwLock::new(Room::new(room_id.to_string())));
            rooms.insert(room_id.to_string(), Arc::clone(&room));
            room
        }
    }

    /// Clean up empty rooms if needed
    #[allow(dead_code)]
    pub async fn cleanup_unused_rooms(&self) {
        let mut rooms = self.rooms.write().await;
        rooms.retain(|_, room| {
            let room_guard = match room.try_read() {
                Ok(guard) => guard,
                Err(_) => return true, // Active write, keep it
            };
            // Keep if there are active subscribers or elements
            room_guard.tx.receiver_count() > 0 || !room_guard.elements.is_empty()
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Point, ToolType};

    fn make_test_element(id: &str) -> DrawElement {
        DrawElement {
            id: id.to_string(),
            tool: ToolType::Rectangle,
            points: vec![Point { x: 10.0, y: 10.0 }, Point { x: 50.0, y: 50.0 }],
            color: "#ffffff".to_string(),
            width: 2.0,
            fill: None,
            text: None,
        }
    }

    #[test]
    fn test_room_elements_crud() {
        let mut room = Room::new("test-room".to_string());
        assert_eq!(room.elements.len(), 0);

        room.add_element(make_test_element("elem-1"));
        room.add_element(make_test_element("elem-2"));
        assert_eq!(room.elements.len(), 2);

        room.delete_element("elem-1");
        assert_eq!(room.elements.len(), 1);
        assert_eq!(room.elements[0].id, "elem-2");

        room.clear();
        assert_eq!(room.elements.len(), 0);
    }

    #[tokio::test]
    async fn test_zero_copy_broadcast_and_echo_suppression() {
        let room = Room::new("test-room".to_string());
        let mut rx1 = room.tx.subscribe();
        let mut rx2 = room.tx.subscribe();

        let sender_id: Arc<str> = "client-user-1".into();
        let payload: Arc<str> = r#"{"type":"room_cleared"}"#.into();

        // Broadcast with sender_id set
        let msg = BroadcastMsg {
            sender_id: Some(Arc::clone(&sender_id)),
            payload: Arc::clone(&payload),
        };
        room.tx.send(msg).expect("Broadcast should succeed");

        // Subscriber 1 (the sender): should detect sender_id matches
        let received1 = rx1.recv().await.expect("rx1 should receive");
        let is_echo_for_client1 = received1.sender_id.as_deref() == Some(&*sender_id);
        assert!(is_echo_for_client1, "Client 1 should detect its own echo");

        // Subscriber 2 (a peer): sender_id does not match
        let received2 = rx2.recv().await.expect("rx2 should receive");
        let is_echo_for_client2 = received2.sender_id.as_deref() == Some("client-user-2");
        assert!(!is_echo_for_client2, "Peer should not treat message as echo");
        assert_eq!(received2.payload, payload);
    }
}
