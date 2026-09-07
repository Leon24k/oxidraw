use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{broadcast, RwLock};

use crate::models::DrawElement;

/// Represents an active collaborative whiteboard session
#[allow(dead_code)]
pub struct Room {
    pub id: String,
    pub elements: Vec<DrawElement>,
    pub tx: broadcast::Sender<String>,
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
